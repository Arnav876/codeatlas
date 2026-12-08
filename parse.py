#!/usr/bin/env python3
"""Parse sample-code/ with the built-in ast module and emit graph.json + data.js.

Every node and edge in the CodeAtlas UI comes from this parse. Nothing is
hand-written: modules, functions, imports and direct calls are all read from
the source files, with exact file and line numbers. Unresolved names (builtins
like print/round, dict methods like .get) are dropped, never guessed.

Outputs:
  graph.json  — the parsed graph, for inspection
  data.js     — `const GRAPH = ...; const SOURCES = {...};` loaded by index.html
                (a <script> include works from file://, where fetch() is blocked)

Usage:  python3 parse.py
"""

import ast
import json
import os

ROOT = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(ROOT, "sample-code")

BUILTINS = {
    "print", "len", "round", "isinstance", "str", "int", "float", "bool",
    "list", "dict", "set", "tuple", "range", "enumerate", "zip", "sorted",
    "min", "max", "sum", "abs", "type", "open",
}


def module_name(path):
    return os.path.splitext(os.path.basename(path))[0]


class CallVisitor(ast.NodeVisitor):
    """Collect calls inside each function of one module."""

    def __init__(self):
        self.current_fn = None
        self.calls = []  # {caller, callee_name, base, line}

    def visit_FunctionDef(self, node):
        prev = self.current_fn
        self.current_fn = node.name
        self.generic_visit(node)
        self.current_fn = prev

    def visit_Call(self, node):
        func = node.func
        if isinstance(func, ast.Name):
            self.calls.append({"caller": self.current_fn, "name": func.id,
                               "base": None, "line": node.lineno})
        elif isinstance(func, ast.Attribute):
            base = func.value.id if isinstance(func.value, ast.Name) else None
            self.calls.append({"caller": self.current_fn, "name": func.attr,
                               "base": base, "line": node.lineno})
        self.generic_visit(node)


def parse_module(path):
    with open(path, encoding="utf-8") as f:
        source = f.read()
    tree = ast.parse(source, filename=path)
    mod = module_name(path)
    functions = {}
    imports = []  # {module, line, names}
    for node in ast.walk(tree):
        if isinstance(node, ast.FunctionDef):
            functions[node.name] = {"line": node.lineno,
                                    "end_line": node.end_lineno}
        elif isinstance(node, ast.Import):
            for alias in node.names:
                imports.append({"module": alias.name.split(".")[0],
                                "line": node.lineno, "names": []})
        elif isinstance(node, ast.ImportFrom):
            if node.module:
                imports.append({"module": node.module.split(".")[0],
                                "line": node.lineno,
                                "names": [a.name for a in node.names]})
    visitor = CallVisitor()
    visitor.visit(tree)
    return mod, functions, imports, visitor.calls, source


def main():
    modules = {}   # name -> {file, functions, imports}
    raw_calls = []  # (module, call)
    sources = {}

    for fname in sorted(os.listdir(SRC)):
        if not fname.endswith(".py"):
            continue
        path = os.path.join(SRC, fname)
        mod, functions, imports, calls, source = parse_module(path)
        modules[mod] = {"file": fname, "functions": functions,
                        "imports": imports}
        sources[fname] = source
        for call in calls:
            raw_calls.append((mod, call))

    # Imported names per module: name -> module it came from.
    imported_from = {}
    for mod, info in modules.items():
        mapping = {}
        for imp in info["imports"]:
            for name in imp["names"]:
                mapping[name] = imp["module"]
        imported_from[mod] = mapping

    # Resolve calls to (module, function) where the target is defined here.
    calls = []
    for mod, call in raw_calls:
        if call["caller"] is None:
            continue  # module-level call (e.g. main() under if __name__): no caller function
        name = call["name"]
        target = None
        if call["base"] is not None:
            # e.g. db.get_user(...) — base must be a module we parsed.
            if call["base"] in modules and name in modules[call["base"]]["functions"]:
                target = (call["base"], name)
        else:
            if name in modules[mod]["functions"]:
                target = (mod, name)
            elif name in imported_from[mod]:
                src = imported_from[mod][name]
                if src in modules and name in modules[src]["functions"]:
                    target = (src, name)
        if target is None:
            continue  # builtin, dict method, or otherwise unresolvable: drop
        calls.append({
            "from_module": mod,
            "from_function": call["caller"],
            "to_module": target[0],
            "to_function": target[1],
            "line": call["line"],
        })

    # Import edges (module -> module), de-duplicated.
    seen = set()
    import_edges = []
    for mod, info in modules.items():
        for imp in info["imports"]:
            key = (mod, imp["module"])
            if imp["module"] in modules and key not in seen:
                seen.add(key)
                import_edges.append({"from": mod, "to": imp["module"],
                                     "line": imp["line"]})

    # Customer-transaction workflow: follow call edges from app.checkout.
    call_map = {}
    for c in calls:
        call_map.setdefault((c["from_module"], c["from_function"]), []).append(c)
    workflow = []
    visited = set()

    def walk(mod, fn):
        key = (mod, fn)
        if key in visited:
            return
        visited.add(key)
        workflow.append({"module": mod, "function": fn,
                         "line": modules[mod]["functions"][fn]["line"]})
        for c in call_map.get(key, []):
            walk(c["to_module"], c["to_function"])

    if "app" in modules and "checkout" in modules["app"]["functions"]:
        walk("app", "checkout")

    graph = {
        "modules": [
            {"name": name,
             "file": info["file"],
             "functions": [{"name": fn, "line": f["line"],
                            "end_line": f["end_line"]}
                           for fn, f in sorted(info["functions"].items(),
                                               key=lambda kv: kv[1]["line"])]}
            for name, info in sorted(modules.items())
        ],
        "imports": import_edges,
        "calls": sorted(calls, key=lambda c: (c["from_module"], c["line"])),
        "workflow": workflow,
    }

    with open(os.path.join(ROOT, "graph.json"), "w", encoding="utf-8") as f:
        json.dump(graph, f, indent=2)

    with open(os.path.join(ROOT, "data.js"), "w", encoding="utf-8") as f:
        f.write("/* Generated by parse.py — do not edit by hand. "
                "Re-run: python3 parse.py */\n")
        f.write("const GRAPH = ")
        f.write(json.dumps(graph))
        f.write(";\nconst SOURCES = ")
        f.write(json.dumps(sources))
        f.write(";\n")

    n_fn = sum(len(m["functions"]) for m in graph["modules"])
    print(f"parsed {len(graph['modules'])} modules, {n_fn} functions, "
          f"{len(import_edges)} import edges, {len(calls)} call edges, "
          f"workflow {len(workflow)} steps")
    print("wrote graph.json and data.js")


if __name__ == "__main__":
    main()
