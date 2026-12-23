/**
 * Money as a person reads and types it (ADR 0128), from the billing package's module without
 * imports, so the desktop's browser build uses the same helpers as the daemon
 * (`apps/ui/src/lib/money.ts` imports it from here).
 */
export * from "@forerunner/billing/cents";
