import type { ArchLayer, EntityKind } from '../types';

export function inferLayerFromName(path: string, content: string): { layer: ArchLayer; entityKind: EntityKind } {
  const p = path.toLowerCase();
  const c = content.toLowerCase();

  // External boundary first: src/external/PaymentGatewayClient contains
  // both "gateway" and "api"-adjacent hints but is NOT presentation.
  if (
    /(^|\/)external(\/|$)/.test(p) ||
    p.includes('paymentgateway') ||
    p.includes('payment_gateway') ||
    p.includes('webhook') ||
    (p.includes('client') && !p.includes('controller'))
  ) {
    return { layer: 'external', entityKind: 'ExternalSystem' };
  }

  if (
    p.includes('controller') ||
    p.includes('gateway') ||
    p.includes('portal') ||
    p.includes('ui') ||
    p.includes('route') ||
    p.includes('api') ||
    p.endsWith('app.py') ||
    c.includes('@restcontroller') ||
    c.includes('@controller') ||
    c.includes('@requestmapping')
  ) {
    return { layer: 'presentation', entityKind: 'API' };
  }

  if (
    p.includes('client') ||
    p.includes('external') ||
    p.includes('webhook') ||
    p.includes('sms') ||
    p.includes('paymentgateway') ||
    p.includes('payment_gateway')
  ) {
    return { layer: 'external', entityKind: 'ExternalSystem' };
  }

  if (
    p.includes('repository') ||
    p.includes('repo') ||
    p.includes('dao') ||
    p.includes('db') ||
    p.includes('store') ||
    p.includes('entity') ||
    p.includes('model') ||
    c.includes('@repository') ||
    c.includes('exec sql')
  ) {
    return { layer: 'data', entityKind: 'Database' };
  }

  return { layer: 'business', entityKind: 'Module' };
}

export function cleanModuleName(path: string): string {
  const base = path.split('/').pop() || path;
  return base.replace(/\.[^.]+$/, '');
}

export const COMMON_KEYWORDS = new Set([
  'if', 'else', 'for', 'while', 'switch', 'case', 'return', 'new', 'throw',
  'catch', 'try', 'finally', 'sizeof', 'typeof', 'await', 'super', 'this',
  'print', 'len', 'round', 'isinstance', 'str', 'int', 'float', 'bool',
  'list', 'dict', 'set', 'tuple', 'range', 'enumerate', 'zip', 'sorted',
  'min', 'max', 'sum', 'abs', 'type', 'open', 'Math', 'System', 'Objects',
  'String', 'Integer', 'BigDecimal', 'Optional', 'List', 'Map', 'Set',
  'println', 'format', 'append', 'get', 'put', 'add', 'remove', 'size',
  'isEmpty', 'equals', 'toString', 'valueOf', 'ok', 'reason',
]);
