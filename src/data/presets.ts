import { analyzeCodebase } from '../engine/analyzer';
import type { CodeGraph, SourceFileInput } from '../engine/types';

export interface PresetProjectMeta {
  id: string;
  name: string;
  languageLabel: string;
  lastAnalyzedLabel: string;
  description: string;
  files: SourceFileInput[];
}

const JAVA_BANKING_FILES: SourceFileInput[] = [
  {
    path: 'src/presentation/CustomerPortalUI.java',
    content: `package com.bank.presentation;

import com.bank.presentation.ApiGateway;

public class CustomerPortalUI {
    private final ApiGateway apiGateway;

    public CustomerPortalUI(ApiGateway apiGateway) {
        this.apiGateway = apiGateway;
    }

    public String submitTransfer(String customerId, String fromAcct, String toAcct, double amount) {
        if (amount <= 0) {
            return "INVALID_AMOUNT";
        }
        return apiGateway.routeTransferRequest(customerId, fromAcct, toAcct, amount);
    }
}`,
  },
  {
    path: 'src/presentation/ApiGateway.java',
    content: `package com.bank.presentation;

import com.bank.presentation.TransactionController;

public class ApiGateway {
    private final TransactionController transactionController;

    public ApiGateway(TransactionController transactionController) {
        this.transactionController = transactionController;
    }

    public String routeTransferRequest(String customerId, String fromAcct, String toAcct, double amount) {
        return transactionController.makePayment(customerId, fromAcct, toAcct, amount);
    }
}`,
  },
  {
    path: 'src/presentation/TransactionController.java',
    content: `package com.bank.presentation;

import com.bank.business.TransactionService;

public class TransactionController {
    private final TransactionService transactionService;

    public TransactionController(TransactionService transactionService) {
        this.transactionService = transactionService;
    }

    // @PostMapping("/api/v1/transactions/transfer")
    public String makePayment(String customerId, String fromAcct, String toAcct, double amount) {
        if (customerId == null || fromAcct == null || toAcct == null) {
            return "400_BAD_REQUEST";
        }
        return transactionService.processTransaction(customerId, fromAcct, toAcct, amount);
    }
}`,
  },
  {
    path: 'src/business/TransactionService.java',
    content: `package com.bank.business;

import com.bank.business.CustomerService;
import com.bank.business.AccountService;
import com.bank.business.NotificationService;
import com.bank.data.TransactionRepository;
import com.bank.external.PaymentGatewayClient;

public class TransactionService {
    private final CustomerService customerService;
    private final AccountService accountService;
    private final NotificationService notificationService;
    private final TransactionRepository transactionRepository;
    private final PaymentGatewayClient paymentGatewayClient;

    public TransactionService(
        CustomerService customerService,
        AccountService accountService,
        NotificationService notificationService,
        TransactionRepository transactionRepository,
        PaymentGatewayClient paymentGatewayClient
    ) {
        this.customerService = customerService;
        this.accountService = accountService;
        this.notificationService = notificationService;
        this.transactionRepository = transactionRepository;
        this.paymentGatewayClient = paymentGatewayClient;
    }

    public String processTransaction(String customerId, String fromAcct, String toAcct, double amount) {
        // 1. Validate customer status
        boolean valid = customerService.validateCustomer(customerId);
        if (!valid) {
            return "CUSTOMER_INVALID";
        }
        // 2. Check balance & authorize external clearing
        boolean funded = accountService.checkBalance(fromAcct, amount);
        if (!funded) {
            return "INSUFFICIENT_FUNDS";
        }
        paymentGatewayClient.authorizeSettlement(fromAcct, amount);
        // 3. Perform debit and credit operations
        accountService.debitAccount(fromAcct, amount);
        accountService.creditAccount(toAcct, amount);
        // 4. Persist transaction and notify customer
        String txnId = transactionRepository.saveTransaction(customerId, fromAcct, toAcct, amount);
        notificationService.sendReceipt(customerId, txnId, amount);
        runOptionalCompliancePlugin(txnId);
        return txnId;
    }

    public void runOptionalCompliancePlugin(String txnId) {
        // Dynamic extension point — statically unresolved
        Class.forName("com.bank.plugins.AuditHook");
    }
}`,
  },
  {
    path: 'src/business/CustomerService.java',
    content: `package com.bank.business;

import com.bank.data.AccountRepository;

public class CustomerService {
    private final AccountRepository accountRepository;

    public CustomerService(AccountRepository accountRepository) {
        this.accountRepository = accountRepository;
    }

    public boolean validateCustomer(String customerId) {
        String status = accountRepository.findCustomerKycStatus(customerId);
        return "VERIFIED".equals(status);
    }
}`,
  },
  {
    path: 'src/business/AccountService.java',
    content: `package com.bank.business;

import com.bank.data.AccountRepository;

public class AccountService {
    private final AccountRepository accountRepository;

    public AccountService(AccountRepository accountRepository) {
        this.accountRepository = accountRepository;
    }

    public boolean checkBalance(String accountId, double amount) {
        double current = accountRepository.getAccountBalance(accountId);
        return current >= amount;
    }

    public void debitAccount(String accountId, double amount) {
        double current = accountRepository.getAccountBalance(accountId);
        accountRepository.updateAccountBalance(accountId, current - amount);
    }

    public void creditAccount(String accountId, double amount) {
        double current = accountRepository.getAccountBalance(accountId);
        accountRepository.updateAccountBalance(accountId, current + amount);
    }
}`,
  },
  {
    path: 'src/business/NotificationService.java',
    content: `package com.bank.business;

import com.bank.external.PaymentGatewayClient;

public class NotificationService {
    private final PaymentGatewayClient paymentGatewayClient;

    public NotificationService(PaymentGatewayClient paymentGatewayClient) {
        this.paymentGatewayClient = paymentGatewayClient;
    }

    public void sendReceipt(String customerId, String txnId, double amount) {
        paymentGatewayClient.sendSmsReceipt(customerId, txnId, amount);
    }
}`,
  },
  {
    path: 'src/data/TransactionRepository.java',
    content: `package com.bank.data;

public class TransactionRepository {
    public String saveTransaction(String customerId, String fromAcct, String toAcct, double amount) {
        // INSERT INTO transactions (customer_id, from_acct, to_acct, amount) VALUES (...)
        return persistLedgerRow(customerId, fromAcct, toAcct, amount);
    }

    public String persistLedgerRow(String customerId, String fromAcct, String toAcct, double amount) {
        return "TXN-" + customerId + "-" + fromAcct;
    }
}`,
  },
  {
    path: 'src/data/AccountRepository.java',
    content: `package com.bank.data;

public class AccountRepository {
    public String findCustomerKycStatus(String customerId) {
        // SELECT kyc_status FROM customers WHERE id = ?
        return "VERIFIED";
    }

    public double getAccountBalance(String accountId) {
        // SELECT balance FROM accounts WHERE account_id = ?
        return 12500.00;
    }

    public void updateAccountBalance(String accountId, double newBalance) {
        // UPDATE accounts SET balance = ? WHERE account_id = ?
    }
}`,
  },
  {
    path: 'src/external/PaymentGatewayClient.java',
    content: `package com.bank.external;

public class PaymentGatewayClient {
    public boolean authorizeSettlement(String accountId, double amount) {
        return chargeRemoteClearing(accountId, amount);
    }

    public boolean chargeRemoteClearing(String accountId, double amount) {
        return amount > 0;
    }

    public void sendSmsReceipt(String customerId, String txnId, double amount) {
        // External SMS webhook dispatch
    }
}`,
  },
];

const PYTHON_SHOP_FILES: SourceFileInput[] = [
  {
    path: 'sample-code/app.py',
    content: `"""Entry point: the checkout flow for one customer."""

from orders import create_order, get_order_summary
from users import get_user_profile


def checkout(user_id, items, card_number):
    profile = get_user_profile(user_id)
    if profile is None:
        return {"ok": False, "reason": "unknown user"}
    result = create_order(user_id, items, card_number)
    if not result["ok"]:
        return result
    summary = get_order_summary(result["order"]["id"])
    return {"ok": True, "summary": summary}


def main():
    items = [{"id": "p1", "price": 12.50, "quantity": 2}]
    print(checkout("u1", items, "1234567812345678"))`,
  },
  {
    path: 'sample-code/orders.py',
    content: `"""Order creation and totals. This is the customer-transaction workflow."""

from db import save_order, get_order
from inventory import check_stock, reserve_stock, release_stock
from payments import process_payment, refund_payment
from users import get_user_profile, is_premium
from utils import format_money
from config import SHIPPING_FLAT


def get_order_total(items):
    total = 0.0
    for item in items:
        total += item["price"] * item["quantity"]
    return round(total, 2)


def create_order(user_id, items, card_number):
    profile = get_user_profile(user_id)
    if profile is None:
        return {"ok": False, "reason": "unknown user"}
    for item in items:
        if not check_stock(item["id"], item["quantity"]):
            return {"ok": False, "reason": "out of stock"}
    for item in items:
        reserve_stock(item["id"], item["quantity"])
    amount = get_order_total(items)
    if is_premium(user_id):
        amount = round(amount * 0.95, 2)
    payment = process_payment(user_id, amount, card_number)
    if not payment["ok"]:
        for item in items:
            release_stock(item["id"], item["quantity"])
        return {"ok": False, "reason": payment["reason"]}
    order = {"id": "o1", "user": user_id, "items": items,
             "total": amount + SHIPPING_FLAT}
    save_order(order)
    return {"ok": True, "order": order}


def cancel_order(order_id):
    order = get_order(order_id)
    if order is None:
        return {"ok": False, "reason": "unknown order"}
    for item in order["items"]:
        release_stock(item["id"], item["quantity"])
    refund_payment(order_id, order["total"])
    return {"ok": True}


def get_order_summary(order_id):
    order = get_order(order_id)
    if order is None:
        return None
    return {"id": order["id"], "user": order["user"],
            "total": order["total"],
            "total_display": format_money(order["total"])}`,
  },
  {
    path: 'sample-code/payments.py',
    content: `"""Payment handling for the shop."""

from config import TAX_RATE, CURRENCY


def validate_card(card_number):
    return isinstance(card_number, str) and len(card_number) == 16


def process_payment(user_id, amount, card_number):
    if not validate_card(card_number):
        return {"ok": False, "reason": "invalid card"}
    total = round(amount * (1 + TAX_RATE), 2)
    return {"ok": True, "charged": total, "currency": CURRENCY}


def refund_payment(order_id, amount):
    return {"ok": True, "order_id": order_id, "refunded": amount}`,
  },
  {
    path: 'sample-code/inventory.py',
    content: `"""Stock checks and reservations."""

from db import get_product


def check_stock(product_id, quantity):
    product = get_product(product_id)
    if product is None:
        return False
    return product["stock"] >= quantity


def reserve_stock(product_id, quantity):
    product = get_product(product_id)
    if product is None or product["stock"] < quantity:
        return False
    product["stock"] -= quantity
    return True


def release_stock(product_id, quantity):
    product = get_product(product_id)
    if product is None:
        return False
    product["stock"] += quantity
    return True`,
  },
  {
    path: 'sample-code/users.py',
    content: `"""User profile helpers."""

from db import get_user, USERS


def get_user_profile(user_id):
    user = get_user(user_id)
    if user is None:
        return None
    return {"id": user_id, "name": user["name"], "premium": user["premium"]}


def register_user(user_id, name, premium=False):
    USERS[user_id] = {"name": name, "premium": premium}
    return user_id


def is_premium(user_id):
    profile = get_user_profile(user_id)
    return bool(profile and profile["premium"])`,
  },
  {
    path: 'sample-code/db.py',
    content: `"""Tiny in-memory database. No external services, just dicts."""

USERS = {
    "u1": {"name": "Ada", "premium": True},
    "u2": {"name": "Bo", "premium": False},
}

PRODUCTS = {
    "p1": {"name": "Widget", "price": 12.50, "stock": 40},
    "p2": {"name": "Gadget", "price": 7.99, "stock": 0},
}

ORDERS = {}


def get_user(user_id):
    return USERS.get(user_id)


def get_product(product_id):
    return PRODUCTS.get(product_id)


def get_order(order_id):
    return ORDERS.get(order_id)


def save_order(order):
    ORDERS[order["id"]] = order
    return order["id"]


def list_orders():
    return list(ORDERS.values())`,
  },
  {
    path: 'sample-code/utils.py',
    content: `"""Small formatting helpers."""


def format_money(amount, currency="USD"):
    return f"{currency} {amount:.2f}"


def slugify(text):
    return text.strip().lower().replace(" ", "-")`,
  },
  {
    path: 'sample-code/config.py',
    content: `"""Shared configuration for the tiny shop app."""

TAX_RATE = 0.08
CURRENCY = "USD"
SHIPPING_FLAT = 5.00
MAX_ITEMS_PER_ORDER = 20`,
  },
];

const COBOL_BANKING_FILES: SourceFileInput[] = [
  {
    path: 'cobol/TXNPROC.cbl',
    content: `       IDENTIFICATION DIVISION.
       PROGRAM-ID. TXNPROC.
       DATA DIVISION.
       WORKING-STORAGE SECTION.
       COPY TXNREC.
       01 WS-HOOK-PROG PIC X(8) VALUE 'FRAUDCHK'.
       PROCEDURE DIVISION.
       1000-MAIN-PROCESS.
           PERFORM 2000-VALIDATE-INPUT.
           CALL 'CUSTVAL' USING WS-CUST-ID.
           CALL 'ACCTMGR' USING WS-ACCT-NO WS-AMOUNT.
           PERFORM 3000-WRITE-TXN-LEDGER.
           CALL WS-HOOK-PROG USING WS-TXN-ID.
           GOBACK.
       2000-VALIDATE-INPUT.
           IF WS-AMOUNT <= 0
              STOP RUN
           END-IF.
       3000-WRITE-TXN-LEDGER.
           EXEC SQL INSERT INTO TXN_LEDGER VALUES (:WS-TXN-ID) END-EXEC.
           CALL 'AUDITLOG' USING WS-TXN-ID.`,
  },
  {
    path: 'cobol/CUSTVAL.cbl',
    content: `       IDENTIFICATION DIVISION.
       PROGRAM-ID. CUSTVAL.
       PROCEDURE DIVISION.
       1000-CHECK-CUSTOMER.
           EXEC SQL SELECT STATUS FROM CUST_MASTER WHERE ID = :WS-ID END-EXEC.
           GOBACK.`,
  },
  {
    path: 'cobol/ACCTMGR.cbl',
    content: `       IDENTIFICATION DIVISION.
       PROGRAM-ID. ACCTMGR.
       PROCEDURE DIVISION.
       1000-UPDATE-BALANCE.
           EXEC SQL SELECT BALANCE FROM ACCT_MASTER WHERE ACCT = :WS-ACCT END-EXEC.
           EXEC SQL UPDATE ACCT_MASTER SET BALANCE = :WS-NEW-BAL END-EXEC.
           GOBACK.`,
  },
  {
    path: 'cobol/AUDITLOG.cbl',
    content: `       IDENTIFICATION DIVISION.
       PROGRAM-ID. AUDITLOG.
       PROCEDURE DIVISION.
       1000-APPEND-AUDIT.
           WRITE AUDIT-RECORD FROM WS-TXN-REC.
           GOBACK.`,
  },
];

const FORTRAN_LEDGER_FILES: SourceFileInput[] = [
  {
    path: 'fortran/LEDGERMAIN.f90',
    content: `PROGRAM LEDGERMAIN
  USE RISKCALC
  USE IOSTORE
  IMPLICIT NONE
  REAL :: BALANCE, EXPOSURE
  CALL LOAD_ACCOUNT_DATA(BALANCE)
  CALL COMPUTE_RISK_SCORE(BALANCE, EXPOSURE)
  CALL WRITE_RISK_REPORT(EXPOSURE)
END PROGRAM LEDGERMAIN`,
  },
  {
    path: 'fortran/RISKCALC.f90',
    content: `SUBROUTINE COMPUTE_RISK_SCORE(BALANCE, EXPOSURE)
  REAL, INTENT(IN) :: BALANCE
  REAL, INTENT(OUT) :: EXPOSURE
  EXPOSURE = BALANCE * 0.125
END SUBROUTINE COMPUTE_RISK_SCORE`,
  },
  {
    path: 'fortran/IOSTORE.f90',
    content: `SUBROUTINE LOAD_ACCOUNT_DATA(BALANCE)
  REAL, INTENT(OUT) :: BALANCE
  READ(10, *) BALANCE
END SUBROUTINE LOAD_ACCOUNT_DATA

SUBROUTINE WRITE_RISK_REPORT(EXPOSURE)
  REAL, INTENT(IN) :: EXPOSURE
  WRITE(20, *) EXPOSURE
END SUBROUTINE WRITE_RISK_REPORT`,
  },
];

export const PRESET_PROJECTS: PresetProjectMeta[] = [
  {
    id: 'customer-transaction-java',
    name: 'Customer-Transaction-System',
    languageLabel: 'Java',
    lastAnalyzedLabel: 'Ready (Live AST)',
    description:
      'Enterprise banking customer-transaction system matching the CODERED’26 reference demonstration (Controller → Service → Account/Repository → Database & External Gateway).',
    files: JAVA_BANKING_FILES,
  },
  {
    id: 'shop-order-python',
    name: 'Shop-Order-Engine',
    languageLabel: 'Python',
    lastAnalyzedLabel: 'Ready (sample-code/)',
    description:
      'Original Python e-commerce checkout and order processing codebase from sample-code/ (8 modules, 22 functions).',
    files: PYTHON_SHOP_FILES,
  },
  {
    id: 'banking-core-cobol',
    name: 'Banking-Core (COBOL)',
    languageLabel: 'COBOL',
    lastAnalyzedLabel: 'Legacy Adapter',
    description:
      'Mainframe COBOL transaction processor demonstrating COPY dependencies, static CALLs, dynamic CALL WS-HOOK-PROG flagging, and DB2/VSAM operations.',
    files: COBOL_BANKING_FILES,
  },
  {
    id: 'risk-ledger-fortran',
    name: 'Risk-Ledger (FORTRAN)',
    languageLabel: 'FORTRAN',
    lastAnalyzedLabel: 'Legacy Adapter',
    description:
      'Legacy FORTRAN quantitative risk engine demonstrating PROGRAM, USE modules, SUBROUTINE calls, and unit dataset READ/WRITE provenance.',
    files: FORTRAN_LEDGER_FILES,
  },
];

export function buildPresetGraph(presetId: string): CodeGraph {
  const preset = PRESET_PROJECTS.find((p) => p.id === presetId) || PRESET_PROJECTS[0];
  return analyzeCodebase({
    projectId: preset.id,
    projectName: preset.name,
    description: preset.description,
    sourceOrigin: 'preset',
    files: preset.files,
  });
}
