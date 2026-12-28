import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  BadgeCheck,
  Building2,
  CheckCircle2,
  Coins,
  FilePlus2,
  RefreshCw,
  ShieldCheck,
  TrendingUp,
  XCircle,
} from "lucide-react";
import type {
  Batch3BankAccount,
  Batch3CashAccount,
  BillingFrequency,
  CostCenterItem,
  CreateRentalAssetPayload,
  CreateRentalContractPayload,
  CustomInstallmentScheduleItem,
  EntityContextData,
  LeaseType,
  MizanWebApiClient,
  O2cCustomer,
  RentalAssetItem,
  RentalAssetMutableStatus,
  RentalAssetProfitability,
  RentalContractDetail,
  RentalContractStatus,
  RentalContractSummary,
  RentalInstallmentItem,
} from "../../api/mizanApiClient";
import { formatDomainCodeLabel, type Dictionary, type LocaleCode } from "../../domain/i18n";
import { formatMinorBigInt } from "../../domain/monetary";
import type { ActiveTenantContext } from "../../domain/onlineOnlyGuard";
import { EmptyOrErrorState } from "../ui/EmptyOrErrorState";
import { RentalMaintenanceRecordsSection } from "./RentalMaintenanceRecordsSection";

interface RentalLeasesViewProps {
  readonly locale: LocaleCode;
  readonly dict: Dictionary;
  readonly isOnline: boolean;
  readonly tenantContext: ActiveTenantContext;
  readonly entityContext?: EntityContextData | null;
  readonly apiClient: MizanWebApiClient;
  readonly customers?: readonly O2cCustomer[];
  readonly cashAccounts?: readonly Batch3CashAccount[];
  readonly bankAccounts?: readonly Batch3BankAccount[];
}

function formatMoney(value: string | bigint, scale: number | null, currency: string | null): string {
  try {
    const amount = typeof value === "bigint" ? value : BigInt(value);
    return currency && scale !== null ? formatMinorBigInt(amount, scale, currency) : amount.toString();
  } catch {
    return "—";
  }
}

function isNonNegativeMinor(value: string): boolean {
  return /^\d+$/.test(value.trim());
}

function isPositiveMinor(value: string): boolean {
  return /^[1-9]\d*$/.test(value.trim());
}

function isPositiveRate(value: string): boolean {
  const clean = value.trim();
  if (!/^\d+(?:\.\d+)?$/.test(clean)) return false;
  return BigInt(clean.replace(".", "")) > 0n;
}

export const RentalLeasesView: React.FC<RentalLeasesViewProps> = ({
  locale,
  dict,
  isOnline,
  tenantContext,
  entityContext,
  apiClient,
  customers: propCustomers,
  cashAccounts: propCashAccounts,
  bankAccounts: propBankAccounts,
}) => {
  const aeId = tenantContext.accountingEntityId.trim();
  const permissions = useMemo(
    () => new Set(entityContext?.actor.permissions ?? []),
    [entityContext?.actor.permissions]
  );
  const hasPerm = useCallback(
    (key: string) => (entityContext ? permissions.has(key) : false),
    [entityContext, permissions]
  );

  const canRead = hasPerm("fixed_asset.read");
  const canCreateAsset = hasPerm("fixed_asset.create");
  const canUpdateAsset = hasPerm("fixed_asset.update");
  const canCreateContract = hasPerm("journal_draft.create");
  const canApproveLifecycle = hasPerm("approval.approve");
  const canPostAccrualOrForfeit = hasPerm("journal_entry.post");
  const canCollectCash = hasPerm("cash_receipt.post");
  const canRefundPayment = hasPerm("payment.post");

  const currencies = entityContext?.currencies ?? [];
  const openPeriods = useMemo(
    () => (entityContext?.fiscal_periods ?? []).filter((p) => p.status === "open"),
    [entityContext?.fiscal_periods]
  );
  const postableAccounts = useMemo(
    () => (entityContext?.ledger_accounts ?? []).filter((a) => a.is_postable),
    [entityContext?.ledger_accounts]
  );
  const baseCurrency = entityContext?.base_currency?.code ?? currencies.find((c) => c.is_base)?.code ?? "";

  const [subTab, setSubTab] = useState<"contracts" | "assets">("contracts");
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [assets, setAssets] = useState<readonly RentalAssetItem[]>([]);
  const [contracts, setContracts] = useState<readonly RentalContractSummary[]>([]);
  const [costCenters, setCostCenters] = useState<readonly CostCenterItem[]>([]);
  const [customers, setCustomers] = useState<readonly O2cCustomer[]>(propCustomers ?? []);
  const [cashAccounts, setCashAccounts] = useState<readonly Batch3CashAccount[]>(propCashAccounts ?? []);
  const [bankAccounts, setBankAccounts] = useState<readonly Batch3BankAccount[]>(propBankAccounts ?? []);

  useEffect(() => {
    if (propCustomers) setCustomers(propCustomers);
  }, [propCustomers]);
  useEffect(() => {
    if (propCashAccounts) setCashAccounts(propCashAccounts);
  }, [propCashAccounts]);
  useEffect(() => {
    if (propBankAccounts) setBankAccounts(propBankAccounts);
  }, [propBankAccounts]);

  const [selectedAssetId, setSelectedAssetId] = useState("");
  const [profitability, setProfitability] = useState<RentalAssetProfitability | null>(null);
  const [assetStatusTarget, setAssetStatusTarget] = useState<Record<string, RentalAssetMutableStatus>>({});

  const [selectedContractId, setSelectedContractId] = useState("");
  const [selectedContract, setSelectedContract] = useState<RentalContractDetail | null>(null);

  // Filters
  const [filterStatus, setFilterStatus] = useState<"" | RentalContractStatus>("");
  const [filterOverdueOnly, setFilterOverdueOnly] = useState(false);
  const [filterExpiringDays, setFilterExpiringDays] = useState("");

  // Asset creation form
  const [assetCode, setAssetCode] = useState("");
  const [assetName, setAssetName] = useState("");
  const [assetCategory, setAssetCategory] = useState("vehicle");
  const [assetCurrency, setAssetCurrency] = useState(baseCurrency || currencies[0]?.code || "");
  const [assetRateMinor, setAssetRateMinor] = useState("10000");
  const [assetLocation, setAssetLocation] = useState("");
  const [assetCostCenterId, setAssetCostCenterId] = useState("");

  // Contract creation form
  const [contractAssetId, setContractAssetId] = useState("");
  const [contractTenantId, setContractTenantId] = useState("");
  const [contractNumber, setContractNumber] = useState("");
  const [leaseType, setLeaseType] = useState<LeaseType>("operating");
  const [billingFrequency, setBillingFrequency] = useState<BillingFrequency>("monthly");
  const [startDate, setStartDate] = useState(new Date().toISOString().slice(0, 10));
  const [endDate, setEndDate] = useState(new Date().toISOString().slice(0, 10));
  const [firstDueDate, setFirstDueDate] = useState(new Date().toISOString().slice(0, 10));
  const [installmentCount, setInstallmentCount] = useState("1");
  const [contractCurrency, setContractCurrency] = useState(baseCurrency || currencies[0]?.code || "");
  const [contractExchangeRate, setContractExchangeRate] = useState("1.000000");
  const [periodicRentMinor, setPeriodicRentMinor] = useState("10000");
  const [securityDepositMinor, setSecurityDepositMinor] = useState("0");
  const [downPaymentMinor, setDownPaymentMinor] = useState("0");
  const [balloonPaymentMinor, setBalloonPaymentMinor] = useState("0");
  const [guarantorName, setGuarantorName] = useState("");
  const [guarantorPhone, setGuarantorPhone] = useState("");
  const [contractCostCenterId, setContractCostCenterId] = useState("");
  const [recAccountId, setRecAccountId] = useState("");
  const [revAccountId, setRevAccountId] = useState("");
  const [depLiabAccountId, setDepLiabAccountId] = useState("");
  const [forfeitIncomeAccountId, setForfeitIncomeAccountId] = useState("");
  const [customScheduleJson, setCustomScheduleJson] = useState("[]");

  // Deposit collect & settle forms
  const [depPeriodId, setDepPeriodId] = useState(tenantContext.fiscalPeriodId || openPeriods[0]?.id || "");
  const [depDate, setDepDate] = useState(new Date().toISOString().slice(0, 10));
  const [depAmountMinor, setDepAmountMinor] = useState("");
  const [depRate, setDepRate] = useState("1.000000");
  const [depSource, setDepSource] = useState<"cash" | "bank">("cash");
  const [depCashAccId, setDepCashAccId] = useState("");
  const [depBankAccId, setDepBankAccId] = useState("");

  const [settlePeriodId, setSettlePeriodId] = useState(tenantContext.fiscalPeriodId || openPeriods[0]?.id || "");
  const [settleDate, setSettleDate] = useState(new Date().toISOString().slice(0, 10));
  const [settleRate, setSettleRate] = useState("1.000000");
  const [settleRefundMinor, setSettleRefundMinor] = useState("0");
  const [settleForfeitMinor, setSettleForfeitMinor] = useState("0");
  const [settleSource, setSettleSource] = useState<"cash" | "bank">("cash");
  const [settleCashAccId, setSettleCashAccId] = useState("");
  const [settleBankAccId, setSettleBankAccId] = useState("");

  // Installment actions
  const [instPeriodId, setInstPeriodId] = useState(tenantContext.fiscalPeriodId || openPeriods[0]?.id || "");
  const [instDate, setInstDate] = useState(new Date().toISOString().slice(0, 10));
  const [instRate, setInstRate] = useState("1.000000");
  const [instSource, setInstSource] = useState<"cash" | "bank">("cash");
  const [instCashAccId, setInstCashAccId] = useState("");
  const [instBankAccId, setInstBankAccId] = useState("");
  const [instCollectAmount, setInstCollectAmount] = useState("");
  const [instWaiveReason, setInstWaiveReason] = useState("");
  const [terminationReason, setTerminationReason] = useState("");

  useEffect(() => {
    const initialCurrency = currencies.find((c) => c.is_base) ?? currencies[0];
    if (!assetCurrency && initialCurrency) setAssetCurrency(initialCurrency.code);
    if (!contractCurrency && initialCurrency) setContractCurrency(initialCurrency.code);
  }, [assetCurrency, contractCurrency, currencies]);

  useEffect(() => {
    const p = tenantContext.fiscalPeriodId || openPeriods[0]?.id || "";
    if (!depPeriodId && p) setDepPeriodId(p);
    if (!settlePeriodId && p) setSettlePeriodId(p);
    if (!instPeriodId && p) setInstPeriodId(p);
  }, [depPeriodId, instPeriodId, openPeriods, settlePeriodId, tenantContext.fiscalPeriodId]);

  const scaleFor = useCallback(
    (code: string | null) => currencies.find((c) => c.code === code)?.minor_unit_scale ?? null,
    [currencies]
  );

  const loadContractDetail = useCallback(
    async (contractId: string) => {
      if (!aeId || !isOnline || !canRead || !contractId) {
        setSelectedContract(null);
        return;
      }
      const res = await apiClient.getRentalContract(aeId, contractId);
      if (res.ok && res.data) {
        setSelectedContract(res.data);
      } else {
        setError(res.errorMessage ?? "Could not load rental contract details.");
      }
    },
    [aeId, apiClient, canRead, isOnline]
  );

  const loadAssetProfitability = useCallback(
    async (assetId: string) => {
      if (!aeId || !isOnline || !canRead || !assetId) return;
      const res = await apiClient.getRentalAssetProfitability(aeId, assetId);
      if (res.ok && res.data) {
        setSelectedAssetId(assetId);
        setProfitability(res.data);
      } else {
        setError(res.errorMessage ?? "Could not load asset profitability summary.");
      }
    },
    [aeId, apiClient, canRead, isOnline]
  );

  const reloadAll = useCallback(
    async (preferContractId?: string) => {
      if (!aeId || !isOnline || !canRead) return;
      setLoading(true);
      setError(null);
      try {
        const expiringDaysNum =
          filterExpiringDays.trim() && /^\d+$/.test(filterExpiringDays.trim())
            ? Number.parseInt(filterExpiringDays.trim(), 10)
            : undefined;
        const [assetsRes, contractsRes, ccRes, custRes, cashRes, bankRes] = await Promise.all([
          apiClient.listRentalAssets(aeId),
          apiClient.listRentalContracts(aeId, {
            ...(filterStatus ? { status: filterStatus } : {}),
            ...(expiringDaysNum !== undefined ? { expiringWithinDays: expiringDaysNum } : {}),
            overdueOnly: filterOverdueOnly,
          }),
          hasPerm("account.read") ? apiClient.listCostCenters(aeId) : Promise.resolve(null),
          propCustomers?.length ? Promise.resolve(null) : apiClient.listCustomers(aeId),
          propCashAccounts?.length ? Promise.resolve(null) : apiClient.listCashAccounts(aeId),
          propBankAccounts?.length ? Promise.resolve(null) : apiClient.listBankAccounts(aeId),
        ]);

        if (assetsRes.ok && assetsRes.data) {
          setAssets(assetsRes.data.items);
        } else {
          setError(assetsRes.errorMessage ?? "Failed to load rental assets.");
        }

        if (contractsRes.ok && contractsRes.data) {
          setContracts(contractsRes.data.items);
          const targetId = preferContractId || selectedContractId || contractsRes.data.items[0]?.id || "";
          if (targetId && contractsRes.data.items.some((c) => c.id === targetId)) {
            setSelectedContractId(targetId);
            await loadContractDetail(targetId);
          } else {
            setSelectedContractId("");
            setSelectedContract(null);
          }
        } else {
          setError(contractsRes.errorMessage ?? "Failed to load rental contracts.");
        }

        if (ccRes && ccRes.ok && ccRes.data) setCostCenters(ccRes.data.items);
        if (custRes && custRes.ok && custRes.data) setCustomers(custRes.data.items);
        if (cashRes && cashRes.ok && cashRes.data) setCashAccounts(cashRes.data);
        if (bankRes && bankRes.ok && bankRes.data) setBankAccounts(bankRes.data);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to load rental leases workspace.");
      } finally {
        setLoading(false);
      }
    },
    [
      aeId,
      apiClient,
      canRead,
      filterExpiringDays,
      filterOverdueOnly,
      filterStatus,
      hasPerm,
      isOnline,
      loadContractDetail,
      propBankAccounts?.length,
      propCashAccounts?.length,
      propCustomers?.length,
      selectedContractId,
    ]
  );

  useEffect(() => {
    void reloadAll();
  }, [aeId, canRead, isOnline]);

  const handleCreateAsset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOnline || !canCreateAsset || !assetCurrency || !isNonNegativeMinor(assetRateMinor)) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const payload: CreateRentalAssetPayload = {
        asset_code: assetCode.trim(),
        name: assetName.trim(),
        asset_category: assetCategory.trim(),
        currency_code: assetCurrency,
        standard_rate_minor: assetRateMinor.trim(),
        location: assetLocation.trim() || null,
        cost_center_id: assetCostCenterId || null,
      };
      const res = await apiClient.createRentalAsset(aeId, payload);
      if (res.ok && res.data) {
        setNotice(`${res.data.asset_code} — ${res.data.name}`);
        setAssetCode("");
        setAssetName("");
        setContractAssetId(res.data.id);
        await reloadAll();
      } else {
        setError(res.errorMessage ?? "Could not create rental asset.");
      }
    } finally {
      setBusy(false);
    }
  };

  const handleChangeAssetStatus = async (assetId: string) => {
    const nextStatus = assetStatusTarget[assetId];
    if (!isOnline || !canUpdateAsset || !nextStatus) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiClient.changeRentalAssetStatus(aeId, assetId, { status: nextStatus });
      if (res.ok) {
        setNotice(`${res.data?.asset_code ?? assetId} -> ${formatDomainCodeLabel(nextStatus, locale)}`);
        await reloadAll();
      } else {
        setError(res.errorMessage ?? "Could not change asset status.");
      }
    } finally {
      setBusy(false);
    }
  };

  const handleCreateContract = async (e: React.FormEvent) => {
    e.preventDefault();
    if (
      !isOnline ||
      !canCreateContract ||
      !contractAssetId ||
      !contractTenantId ||
      !contractCurrency ||
      !isPositiveRate(contractExchangeRate) ||
      !isPositiveMinor(periodicRentMinor)
    ) {
      return;
    }
    let parsedCustom: CustomInstallmentScheduleItem[] | undefined;
    if (billingFrequency === "custom") {
      try {
        const raw = JSON.parse(customScheduleJson) as unknown;
        if (!Array.isArray(raw)) {
          setError("custom_schedule must be a JSON array.");
          return;
        }
        parsedCustom = raw as CustomInstallmentScheduleItem[];
      } catch {
        setError("Invalid custom_schedule JSON.");
        return;
      }
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const payload: CreateRentalContractPayload = {
        rental_asset_id: contractAssetId,
        party_link_id: contractTenantId,
        contract_number: contractNumber.trim(),
        lease_type: leaseType,
        billing_frequency: billingFrequency,
        start_date: startDate,
        end_date: endDate,
        first_due_date: firstDueDate || startDate,
        installment_count: Number.parseInt(installmentCount, 10) || 1,
        currency_code: contractCurrency,
        exchange_rate: contractExchangeRate.trim(),
        periodic_rent_minor: periodicRentMinor.trim(),
        security_deposit_minor: securityDepositMinor.trim() || "0",
        down_payment_minor: downPaymentMinor.trim() || "0",
        balloon_payment_minor: balloonPaymentMinor.trim() || "0",
        guarantor_name: guarantorName.trim() || null,
        guarantor_phone: guarantorPhone.trim() || null,
        cost_center_id: contractCostCenterId || null,
        rental_receivable_account_id: recAccountId,
        rental_revenue_account_id: revAccountId,
        security_deposit_liability_account_id: depLiabAccountId,
        deposit_forfeiture_income_account_id: forfeitIncomeAccountId || null,
        ...(parsedCustom ? { custom_schedule: parsedCustom } : {}),
      };
      const res = await apiClient.createRentalContract(aeId, payload);
      if (res.ok && res.data) {
        setNotice(`${res.data.contract_number}`);
        setContractNumber("");
        await reloadAll(res.data.id);
      } else {
        setError(res.errorMessage ?? "Could not create lease contract.");
      }
    } finally {
      setBusy(false);
    }
  };

  const handleActivate = async () => {
    if (!selectedContract || !isOnline || !canApproveLifecycle) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiClient.activateRentalContract(aeId, selectedContract.id, {});
      if (res.ok) {
        setNotice(selectedContract.contract_number);
        await reloadAll(selectedContract.id);
      } else {
        setError(res.errorMessage ?? "Could not activate rental contract.");
      }
    } finally {
      setBusy(false);
    }
  };

  const handleClose = async () => {
    if (!selectedContract || !isOnline || !canApproveLifecycle) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiClient.closeRentalContract(aeId, selectedContract.id, {});
      if (res.ok) {
        setNotice(selectedContract.contract_number);
        await reloadAll(selectedContract.id);
      } else {
        setError(res.errorMessage ?? "Could not close rental contract.");
      }
    } finally {
      setBusy(false);
    }
  };

  const handleTerminate = async () => {
    if (!selectedContract || !isOnline || !canApproveLifecycle || terminationReason.trim().length < 2) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiClient.terminateRentalContract(aeId, selectedContract.id, {
        termination_reason: terminationReason.trim(),
      });
      if (res.ok) {
        setNotice(selectedContract.contract_number);
        setTerminationReason("");
        await reloadAll(selectedContract.id);
      } else {
        setError(res.errorMessage ?? "Could not terminate rental contract.");
      }
    } finally {
      setBusy(false);
    }
  };

  const handleCollectDeposit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedContract || !isOnline || !canCollectCash || !depPeriodId || !isPositiveMinor(depAmountMinor)) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiClient.collectRentalDeposit(aeId, selectedContract.id, {
        fiscal_period_id: depPeriodId,
        receipt_date: depDate,
        amount_minor: depAmountMinor.trim(),
        exchange_rate: depRate.trim(),
        payment_source_type: depSource,
        cash_account_id: depSource === "cash" ? depCashAccId : null,
        bank_account_id: depSource === "bank" ? depBankAccId : null,
      });
      if (res.ok && res.data) {
        setNotice(`${res.data.cash_receipt_document_number}`);
        setDepAmountMinor("");
        await reloadAll(selectedContract.id);
      } else {
        setError(res.errorMessage ?? "Could not collect security deposit.");
      }
    } finally {
      setBusy(false);
    }
  };

  const handleSettleDeposit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedContract || !isOnline || !settlePeriodId) return;
    const refund = BigInt(isNonNegativeMinor(settleRefundMinor) ? settleRefundMinor.trim() : "0");
    const forfeit = BigInt(isNonNegativeMinor(settleForfeitMinor) ? settleForfeitMinor.trim() : "0");
    if (refund + forfeit <= 0n) return;
    if (refund > 0n && !canRefundPayment) return;
    if (forfeit > 0n && !canPostAccrualOrForfeit) return;

    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiClient.settleRentalDeposit(aeId, selectedContract.id, {
        fiscal_period_id: settlePeriodId,
        settlement_date: settleDate,
        exchange_rate: settleRate.trim(),
        refund_minor: refund.toString(),
        forfeit_minor: forfeit.toString(),
        ...(refund > 0n
          ? {
              payment_source_type: settleSource,
              cash_account_id: settleSource === "cash" ? settleCashAccId : null,
              bank_account_id: settleSource === "bank" ? settleBankAccId : null,
              payment_method: settleSource === "bank" ? "bank_transfer" : "cash",
            }
          : {}),
      });
      if (res.ok && res.data) {
        setNotice(res.data.payment_document_number ?? selectedContract.contract_number);
        setSettleRefundMinor("0");
        setSettleForfeitMinor("0");
        await reloadAll(selectedContract.id);
      } else {
        setError(res.errorMessage ?? "Could not settle security deposit.");
      }
    } finally {
      setBusy(false);
    }
  };

  const handleAccrueInstallment = async (inst: RentalInstallmentItem) => {
    if (!selectedContract || !isOnline || !canPostAccrualOrForfeit || !instPeriodId) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiClient.accrueRentalInstallment(aeId, selectedContract.id, inst.id, {
        fiscal_period_id: instPeriodId,
        accrual_date: instDate,
        exchange_rate: instRate.trim(),
      });
      if (res.ok && res.data) {
        setNotice(`${res.data.journal_document_number}`);
        await reloadAll(selectedContract.id);
      } else {
        setError(res.errorMessage ?? "Could not accrue installment.");
      }
    } finally {
      setBusy(false);
    }
  };

  const handleCollectInstallment = async (inst: RentalInstallmentItem) => {
    if (!selectedContract || !isOnline || !canCollectCash || !instPeriodId) return;
    const dueRemaining = (BigInt(inst.amount_due_minor) - BigInt(inst.amount_collected_minor)).toString();
    const amountToCollect = isPositiveMinor(instCollectAmount) ? instCollectAmount.trim() : dueRemaining;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiClient.collectRentalInstallment(aeId, selectedContract.id, inst.id, {
        fiscal_period_id: instPeriodId,
        receipt_date: instDate,
        amount_minor: amountToCollect,
        exchange_rate: instRate.trim(),
        payment_source_type: instSource,
        cash_account_id: instSource === "cash" ? instCashAccId : null,
        bank_account_id: instSource === "bank" ? instBankAccId : null,
      });
      if (res.ok && res.data) {
        setNotice(`${res.data.cash_receipt_document_number}`);
        setInstCollectAmount("");
        await reloadAll(selectedContract.id);
      } else {
        setError(res.errorMessage ?? "Could not collect installment.");
      }
    } finally {
      setBusy(false);
    }
  };

  const handleWaiveInstallment = async (inst: RentalInstallmentItem) => {
    if (!selectedContract || !isOnline || !canApproveLifecycle || instWaiveReason.trim().length < 2) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiClient.waiveRentalInstallment(aeId, selectedContract.id, inst.id, {
        reason: instWaiveReason.trim(),
      });
      if (res.ok) {
        setNotice(`#${inst.installment_no}`);
        setInstWaiveReason("");
        await reloadAll(selectedContract.id);
      } else {
        setError(res.errorMessage ?? "Could not waive installment.");
      }
    } finally {
      setBusy(false);
    }
  };

  const contractScale = scaleFor(selectedContract?.currency_code ?? null);
  const matchingDepositCash = cashAccounts.filter(
    (c) => c.is_active && (!selectedContract || c.currency_code === selectedContract.currency_code)
  );
  const matchingDepositBank = bankAccounts.filter(
    (b) => b.is_active && (!selectedContract || b.currency_code === selectedContract.currency_code)
  );

  if (!aeId || !canRead) {
    return (
      <EmptyOrErrorState
        state={!aeId ? "no_context" : "error"}
        locale={locale}
        title={dict.m39Title}
        description={!aeId ? dict.reasonNoEntity : dict.m39Subtitle}
      />
    );
  }

  return (
    <div dir={locale === "ar" ? "rtl" : "ltr"} className="space-y-6" data-testid="rental-leases-view">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
        <div>
          <h2 className="text-lg font-bold flex items-center gap-2">
            <Building2 className="h-5 w-5 text-[#881C2D]" />
            {dict.m39Title}
          </h2>
          <p className="text-xs text-slate-500 mt-1">{dict.m39Subtitle}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid="rental-subtab-contracts"
            onClick={() => setSubTab("contracts")}
            className={`min-h-[40px] px-3 py-1.5 rounded-md text-xs font-semibold ${
              subTab === "contracts"
                ? "bg-[#881C2D] text-white"
                : "border border-slate-200 dark:border-slate-700"
            }`}
          >
            {dict.m39ContractsTab} ({contracts.length})
          </button>
          <button
            type="button"
            data-testid="rental-subtab-assets"
            onClick={() => setSubTab("assets")}
            className={`min-h-[40px] px-3 py-1.5 rounded-md text-xs font-semibold ${
              subTab === "assets"
                ? "bg-[#881C2D] text-white"
                : "border border-slate-200 dark:border-slate-700"
            }`}
          >
            {dict.m39AssetsTab} ({assets.length})
          </button>
          <button
            type="button"
            data-testid="rental-refresh-btn"
            disabled={!isOnline || loading}
            onClick={() => void reloadAll()}
            className="min-h-[40px] inline-flex items-center gap-1.5 rounded-md border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-medium"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            {dict.actionRefresh}
          </button>
        </div>
      </div>

      {!isOnline && (
        <div
          role="alert"
          data-testid="rental-offline-banner"
          className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 flex items-center gap-2"
        >
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{dict.reasonOffline}</span>
        </div>
      )}

      {error && (
        <div
          role="alert"
          data-testid="rental-error-banner"
          className="rounded-lg border border-rose-300 bg-rose-50 p-3 text-xs text-rose-900 flex items-center gap-2"
        >
          <XCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {notice && (
        <div
          data-testid="rental-notice-banner"
          className="rounded-lg border border-emerald-300 bg-emerald-50 p-3 text-xs text-emerald-900 flex items-center gap-2"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {subTab === "assets" && (
        <div className="grid grid-cols-1 lg:grid-cols-[360px_1fr] gap-5">
          {canCreateAsset && (
            <form
              data-testid="rental-asset-create-form"
              onSubmit={(e) => void handleCreateAsset(e)}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3 h-fit"
            >
              <h3 className="text-sm font-bold flex items-center gap-2">
                <FilePlus2 className="h-4 w-4 text-[#881C2D]" />
                {dict.m39CreateAsset}
              </h3>
              <label className="block text-xs space-y-1">
                <span>{dict.m39AssetCode}</span>
                <input
                  data-testid="rental-asset-code"
                  value={assetCode}
                  onChange={(e) => setAssetCode(e.target.value)}
                  required
                  className="w-full rounded border p-2 bg-transparent"
                />
              </label>
              <label className="block text-xs space-y-1">
                <span>{dict.m39AssetName}</span>
                <input
                  data-testid="rental-asset-name"
                  value={assetName}
                  onChange={(e) => setAssetName(e.target.value)}
                  required
                  className="w-full rounded border p-2 bg-transparent"
                />
              </label>
              <label className="block text-xs space-y-1">
                <span>{dict.m39AssetCategory}</span>
                <input
                  data-testid="rental-asset-category"
                  value={assetCategory}
                  onChange={(e) => setAssetCategory(e.target.value)}
                  required
                  className="w-full rounded border p-2 bg-transparent"
                />
              </label>
              <label className="block text-xs space-y-1">
                <span>{dict.colCurrency}</span>
                <select
                  data-testid="rental-asset-currency"
                  value={assetCurrency}
                  onChange={(e) => setAssetCurrency(e.target.value)}
                  required
                  className="w-full rounded border p-2 bg-transparent"
                >
                  <option value="">{dict.m38ChooseCurrency}</option>
                  {currencies.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.code} — {c.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-xs space-y-1">
                <span>{dict.m39StandardRate}</span>
                <input
                  data-testid="rental-asset-rate"
                  inputMode="numeric"
                  pattern="[0-9]+"
                  value={assetRateMinor}
                  onChange={(e) => setAssetRateMinor(e.target.value)}
                  required
                  className="w-full rounded border p-2 bg-transparent"
                />
              </label>
              <label className="block text-xs space-y-1">
                <span>{dict.m39Location}</span>
                <input
                  data-testid="rental-asset-location"
                  value={assetLocation}
                  onChange={(e) => setAssetLocation(e.target.value)}
                  className="w-full rounded border p-2 bg-transparent"
                />
              </label>
              <label className="block text-xs space-y-1">
                <span>{dict.m37CostCenter}</span>
                <select
                  data-testid="rental-asset-cost-center"
                  value={assetCostCenterId}
                  onChange={(e) => setAssetCostCenterId(e.target.value)}
                  className="w-full rounded border p-2 bg-transparent"
                >
                  <option value="">{dict.m37NoCostCenter}</option>
                  {costCenters
                    .filter((cc) => cc.is_active)
                    .map((cc) => (
                      <option key={cc.id} value={cc.id}>
                        {cc.code} — {cc.name}
                      </option>
                    ))}
                </select>
              </label>
              <button
                data-testid="rental-asset-create-submit"
                type="submit"
                disabled={!isOnline || busy || !assetCurrency || !isNonNegativeMinor(assetRateMinor)}
                className="w-full min-h-[40px] rounded bg-[#881C2D] px-4 text-xs font-semibold text-white"
              >
                {dict.m39CreateAsset}
              </button>
            </form>
          )}

          <div className="space-y-4">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b text-start">
                    <th className="p-2">{dict.m39AssetCode}</th>
                    <th className="p-2">{dict.m39AssetName}</th>
                    <th className="p-2">{dict.m39StandardRate}</th>
                    <th className="p-2">{dict.m37Status}</th>
                    <th className="p-2">{dict.m39Profitability}</th>
                  </tr>
                </thead>
                <tbody>
                  {assets.map((asset) => (
                    <tr key={asset.id} data-testid={`rental-asset-row-${asset.id}`} className="border-b border-slate-100 dark:border-slate-800">
                      <td className="p-2 font-mono">{asset.asset_code}</td>
                      <td className="p-2">{asset.name}</td>
                      <td className="p-2 tabular-nums">
                        {formatMoney(asset.standard_rate_minor, scaleFor(asset.currency_code), asset.currency_code)}
                      </td>
                      <td className="p-2">
                        <span className="inline-block rounded bg-slate-100 dark:bg-slate-800 px-2 py-0.5">
                          {formatDomainCodeLabel(asset.status, locale)}
                        </span>
                        {canUpdateAsset && asset.status !== "leased" && (
                          <div className="mt-1 flex items-center gap-1">
                            <select
                              data-testid={`rental-asset-status-select-${asset.id}`}
                              value={assetStatusTarget[asset.id] ?? "available"}
                              onChange={(e) =>
                                setAssetStatusTarget((prev) => ({
                                  ...prev,
                                  [asset.id]: e.target.value as RentalAssetMutableStatus,
                                }))
                              }
                              className="rounded border px-1.5 py-0.5 bg-transparent"
                            >
                              <option value="available">{formatDomainCodeLabel("available", locale)}</option>
                              <option value="maintenance">{formatDomainCodeLabel("maintenance", locale)}</option>
                              <option value="retired">{formatDomainCodeLabel("retired", locale)}</option>
                            </select>
                            <button
                              type="button"
                              data-testid={`rental-asset-status-submit-${asset.id}`}
                              disabled={!isOnline || busy}
                              onClick={() => void handleChangeAssetStatus(asset.id)}
                              className="rounded border px-2 py-0.5"
                            >
                              {dict.actionSave}
                            </button>
                          </div>
                        )}
                      </td>
                      <td className="p-2">
                        <button
                          type="button"
                          data-testid={`rental-asset-profitability-btn-${asset.id}`}
                          onClick={() => void loadAssetProfitability(asset.id)}
                          className="inline-flex items-center gap-1 rounded border px-2 py-1"
                        >
                          <TrendingUp className="h-3.5 w-3.5" />
                          {dict.m39Profitability}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {profitability && selectedAssetId === profitability.asset_id && (
              <div
                data-testid="rental-asset-profitability-panel"
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 grid grid-cols-2 md:grid-cols-4 gap-3 text-xs"
              >
                <div className="rounded border p-3">
                  <p className="text-slate-500">{dict.m39AssetName}</p>
                  <p className="font-semibold">{profitability.asset_code} — {profitability.asset_name}</p>
                </div>
                <div className="rounded border p-3">
                  <p className="text-slate-500">{dict.m39Accrue}</p>
                  <p className="font-semibold tabular-nums">
                    {formatMoney(
                      profitability.gl_recognized_revenue_base_minor,
                      scaleFor(profitability.base_currency_code),
                      profitability.base_currency_code
                    )}
                  </p>
                </div>
                <div className="rounded border p-3">
                  <p className="text-slate-500">{dict.m39Collect}</p>
                  <p className="font-semibold tabular-nums">
                    {formatMoney(
                      profitability.collected_installments_base_minor,
                      scaleFor(profitability.base_currency_code),
                      profitability.base_currency_code
                    )}
                  </p>
                </div>
                <div className="rounded border p-3">
                  <p className="text-slate-500">{dict.m39ForfeitAmount}</p>
                  <p className="font-semibold tabular-nums">
                    {formatMoney(
                      profitability.deposit_forfeited_base_minor,
                      scaleFor(profitability.base_currency_code),
                      profitability.base_currency_code
                    )}
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {subTab === "contracts" && (
        <div className="space-y-5">
          {/* Filters Bar */}
          <div className="flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 text-xs">
            <label className="space-y-1">
              <span>{dict.m37Status}</span>
              <select
                data-testid="rental-filter-status"
                value={filterStatus}
                onChange={(e) => setFilterStatus(e.target.value as "" | RentalContractStatus)}
                className="block rounded border p-2 bg-transparent"
              >
                <option value="">{locale === "ar" ? "الكل" : "All"}</option>
                <option value="draft">draft</option>
                <option value="active">active</option>
                <option value="closed">closed</option>
                <option value="terminated">terminated</option>
              </select>
            </label>
            <label className="inline-flex items-center gap-2 pb-2">
              <input
                type="checkbox"
                data-testid="rental-filter-overdue"
                checked={filterOverdueOnly}
                onChange={(e) => setFilterOverdueOnly(e.target.checked)}
              />
              <span>{dict.m39OverdueOnly}</span>
            </label>
            <label className="space-y-1">
              <span>{dict.m39ExpiringDays}</span>
              <input
                data-testid="rental-filter-expiring-days"
                inputMode="numeric"
                pattern="[0-9]*"
                value={filterExpiringDays}
                onChange={(e) => setFilterExpiringDays(e.target.value)}
                placeholder="30"
                className="block w-28 rounded border p-2 bg-transparent"
              />
            </label>
            <button
              type="button"
              data-testid="rental-filter-apply"
              disabled={!isOnline || loading}
              onClick={() => void reloadAll()}
              className="min-h-[38px] rounded bg-[#881C2D] px-3 text-white font-semibold"
            >
              {locale === "ar" ? "تصفية" : "Filter"}
            </button>
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-[410px_1fr] gap-5">
            {/* Left column: Create contract & list */}
            <div className="space-y-4">
              {canCreateContract && (
                <form
                  data-testid="rental-contract-create-form"
                  onSubmit={(e) => void handleCreateContract(e)}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2.5 text-xs"
                >
                  <h3 className="text-sm font-bold flex items-center gap-2">
                    <FilePlus2 className="h-4 w-4 text-[#881C2D]" />
                    {dict.m39CreateContract}
                  </h3>
                  <label className="block space-y-1">
                    <span>{dict.m39AssetsTab}</span>
                    <select
                      data-testid="rental-contract-asset"
                      value={contractAssetId}
                      onChange={(e) => setContractAssetId(e.target.value)}
                      required
                      className="w-full rounded border p-2 bg-transparent"
                    >
                      <option value="">{dict.m38ChooseAccount}</option>
                      {assets.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.asset_code} — {a.name} ({formatDomainCodeLabel(a.status, locale)})
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block space-y-1">
                    <span>{dict.m39Tenant}</span>
                    <select
                      data-testid="rental-contract-tenant"
                      value={contractTenantId}
                      onChange={(e) => setContractTenantId(e.target.value)}
                      required
                      className="w-full rounded border p-2 bg-transparent"
                    >
                      <option value="">{dict.m38ChooseAccount}</option>
                      {customers.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.code ?? ""} {c.display_name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <label className="block space-y-1">
                      <span>{dict.m39ContractNumber}</span>
                      <input
                        data-testid="rental-contract-number"
                        value={contractNumber}
                        onChange={(e) => setContractNumber(e.target.value)}
                        required
                        className="w-full rounded border p-2 bg-transparent"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span>{dict.m39LeaseType}</span>
                      <select
                        data-testid="rental-contract-lease-type"
                        value={leaseType}
                        onChange={(e) => setLeaseType(e.target.value as LeaseType)}
                        className="w-full rounded border p-2 bg-transparent"
                      >
                        <option value="operating">{formatDomainCodeLabel("operating", locale)}</option>
                        <option value="lease_to_own">{formatDomainCodeLabel("lease_to_own", locale)}</option>
                      </select>
                    </label>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <label className="block space-y-1">
                      <span>{dict.m39BillingFrequency}</span>
                      <select
                        data-testid="rental-contract-frequency"
                        value={billingFrequency}
                        onChange={(e) => setBillingFrequency(e.target.value as BillingFrequency)}
                        className="w-full rounded border p-2 bg-transparent"
                      >
                        <option value="monthly">{formatDomainCodeLabel("monthly", locale)}</option>
                        <option value="quarterly">{formatDomainCodeLabel("quarterly", locale)}</option>
                        <option value="semiannual">{formatDomainCodeLabel("semiannual", locale)}</option>
                        <option value="annual">{formatDomainCodeLabel("annual", locale)}</option>
                        <option value="custom">{formatDomainCodeLabel("custom", locale)}</option>
                      </select>
                    </label>
                    <label className="block space-y-1">
                      <span>{dict.m39InstallmentCount}</span>
                      <input
                        data-testid="rental-contract-count"
                        type="number"
                        min={1}
                        max={360}
                        value={installmentCount}
                        onChange={(e) => setInstallmentCount(e.target.value)}
                        required
                        className="w-full rounded border p-2 bg-transparent"
                      />
                    </label>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <label className="block space-y-1">
                      <span>{dict.m39StartDate}</span>
                      <input
                        data-testid="rental-contract-start"
                        type="date"
                        value={startDate}
                        onChange={(e) => setStartDate(e.target.value)}
                        required
                        className="w-full rounded border p-2 bg-transparent"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span>{dict.m39EndDate}</span>
                      <input
                        data-testid="rental-contract-end"
                        type="date"
                        value={endDate}
                        onChange={(e) => setEndDate(e.target.value)}
                        required
                        className="w-full rounded border p-2 bg-transparent"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span>{dict.m39FirstDueDate}</span>
                      <input
                        data-testid="rental-contract-first-due"
                        type="date"
                        value={firstDueDate}
                        onChange={(e) => setFirstDueDate(e.target.value)}
                        required
                        className="w-full rounded border p-2 bg-transparent"
                      />
                    </label>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <label className="block space-y-1">
                      <span>{dict.colCurrency}</span>
                      <select
                        data-testid="rental-contract-currency"
                        value={contractCurrency}
                        onChange={(e) => setContractCurrency(e.target.value)}
                        required
                        className="w-full rounded border p-2 bg-transparent"
                      >
                        <option value="">{dict.m38ChooseCurrency}</option>
                        {currencies.map((c) => (
                          <option key={c.code} value={c.code}>
                            {c.code}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="block space-y-1">
                      <span>{dict.colRate}</span>
                      <input
                        data-testid="rental-contract-rate"
                        value={contractExchangeRate}
                        onChange={(e) => setContractExchangeRate(e.target.value)}
                        required
                        className="w-full rounded border p-2 bg-transparent"
                      />
                    </label>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <label className="block space-y-1">
                      <span>{dict.m39PeriodicRent}</span>
                      <input
                        data-testid="rental-contract-rent"
                        inputMode="numeric"
                        value={periodicRentMinor}
                        onChange={(e) => setPeriodicRentMinor(e.target.value)}
                        required
                        className="w-full rounded border p-2 bg-transparent"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span>{dict.m39SecurityDeposit}</span>
                      <input
                        data-testid="rental-contract-deposit"
                        inputMode="numeric"
                        value={securityDepositMinor}
                        onChange={(e) => setSecurityDepositMinor(e.target.value)}
                        className="w-full rounded border p-2 bg-transparent"
                      />
                    </label>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <label className="block space-y-1">
                      <span>{dict.m39DownPayment}</span>
                      <input
                        data-testid="rental-contract-down-payment"
                        inputMode="numeric"
                        value={downPaymentMinor}
                        onChange={(e) => setDownPaymentMinor(e.target.value)}
                        className="w-full rounded border p-2 bg-transparent"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span>{dict.m39BalloonPayment}</span>
                      <input
                        data-testid="rental-contract-balloon"
                        inputMode="numeric"
                        value={balloonPaymentMinor}
                        onChange={(e) => setBalloonPaymentMinor(e.target.value)}
                        className="w-full rounded border p-2 bg-transparent"
                      />
                    </label>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <label className="block space-y-1">
                      <span>{dict.m39GuarantorName}</span>
                      <input
                        data-testid="rental-contract-guarantor-name"
                        value={guarantorName}
                        onChange={(e) => setGuarantorName(e.target.value)}
                        className="w-full rounded border p-2 bg-transparent"
                      />
                    </label>
                    <label className="block space-y-1">
                      <span>{dict.m39GuarantorPhone}</span>
                      <input
                        data-testid="rental-contract-guarantor-phone"
                        value={guarantorPhone}
                        onChange={(e) => setGuarantorPhone(e.target.value)}
                        className="w-full rounded border p-2 bg-transparent"
                      />
                    </label>
                  </div>
                  <label className="block space-y-1">
                    <span>{dict.m37CostCenter}</span>
                    <select
                      data-testid="rental-contract-cost-center"
                      value={contractCostCenterId}
                      onChange={(e) => setContractCostCenterId(e.target.value)}
                      className="w-full rounded border p-2 bg-transparent"
                    >
                      <option value="">{dict.m37NoCostCenter}</option>
                      {costCenters
                        .filter((cc) => cc.is_active)
                        .map((cc) => (
                          <option key={cc.id} value={cc.id}>
                            {cc.code} — {cc.name}
                          </option>
                        ))}
                    </select>
                  </label>
                  <label className="block space-y-1">
                    <span>{dict.m39ReceivableAccount}</span>
                    <select
                      data-testid="rental-contract-rec-acc"
                      value={recAccountId}
                      onChange={(e) => setRecAccountId(e.target.value)}
                      required
                      className="w-full rounded border p-2 bg-transparent"
                    >
                      <option value="">{dict.m38ChooseAccount}</option>
                      {postableAccounts
                        .filter((a) => a.account_class === "asset")
                        .map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.code} — {a.name}
                          </option>
                        ))}
                    </select>
                  </label>
                  <label className="block space-y-1">
                    <span>{dict.m39RevenueAccount}</span>
                    <select
                      data-testid="rental-contract-rev-acc"
                      value={revAccountId}
                      onChange={(e) => setRevAccountId(e.target.value)}
                      required
                      className="w-full rounded border p-2 bg-transparent"
                    >
                      <option value="">{dict.m38ChooseAccount}</option>
                      {postableAccounts
                        .filter((a) => a.account_class === "revenue")
                        .map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.code} — {a.name}
                          </option>
                        ))}
                    </select>
                  </label>
                  <label className="block space-y-1">
                    <span>{dict.m39DepositLiabilityAccount}</span>
                    <select
                      data-testid="rental-contract-dep-acc"
                      value={depLiabAccountId}
                      onChange={(e) => setDepLiabAccountId(e.target.value)}
                      required
                      className="w-full rounded border p-2 bg-transparent"
                    >
                      <option value="">{dict.m38ChooseAccount}</option>
                      {postableAccounts
                        .filter((a) => a.account_class === "liability")
                        .map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.code} — {a.name}
                          </option>
                        ))}
                    </select>
                  </label>
                  <label className="block space-y-1">
                    <span>{dict.m39ForfeitureIncomeAccount}</span>
                    <select
                      data-testid="rental-contract-forfeit-acc"
                      value={forfeitIncomeAccountId}
                      onChange={(e) => setForfeitIncomeAccountId(e.target.value)}
                      className="w-full rounded border p-2 bg-transparent"
                    >
                      <option value="">{dict.m38ChooseAccount}</option>
                      {postableAccounts
                        .filter((a) => a.account_class === "revenue")
                        .map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.code} — {a.name}
                          </option>
                        ))}
                    </select>
                  </label>
                  {billingFrequency === "custom" && (
                    <label className="block space-y-1">
                      <span>Custom Schedule JSON</span>
                      <textarea
                        data-testid="rental-contract-custom-json"
                        value={customScheduleJson}
                        onChange={(e) => setCustomScheduleJson(e.target.value)}
                        rows={3}
                        className="w-full rounded border p-2 font-mono bg-transparent"
                      />
                    </label>
                  )}
                  <button
                    data-testid="rental-contract-create-submit"
                    type="submit"
                    disabled={
                      !isOnline ||
                      busy ||
                      !contractAssetId ||
                      !contractTenantId ||
                      !contractCurrency ||
                      !recAccountId ||
                      !revAccountId ||
                      !depLiabAccountId ||
                      !isPositiveRate(contractExchangeRate) ||
                      !isPositiveMinor(periodicRentMinor)
                    }
                    className="w-full min-h-[40px] rounded bg-[#881C2D] px-4 font-semibold text-white"
                  >
                    {dict.m39CreateContract}
                  </button>
                </form>
              )}

              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2">
                <h3 className="text-sm font-bold">{dict.m39ContractsTab}</h3>
                {contracts.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    data-testid={`rental-contract-row-${c.id}`}
                    onClick={() => {
                      setSelectedContractId(c.id);
                      void loadContractDetail(c.id);
                    }}
                    className={`w-full rounded-md border p-3 text-start text-xs ${
                      selectedContractId === c.id
                        ? "border-[#881C2D] bg-rose-50/50 dark:bg-rose-950/20"
                        : "border-slate-200 dark:border-slate-800"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold">{c.contract_number}</span>
                      <span className="rounded bg-slate-100 dark:bg-slate-800 px-2 py-0.5">
                        {formatDomainCodeLabel(c.status, locale)}
                      </span>
                    </div>
                    <p className="text-slate-500 mt-1">
                      {c.asset_code} · {c.tenant_name} · {formatDomainCodeLabel(c.lease_type, locale)}
                    </p>
                    {c.overdue_installments_count > 0 && (
                      <p className="text-rose-700 font-semibold mt-1">
                        {dict.m39OverdueOnly}: {c.overdue_installments_count} (
                        {formatMoney(c.overdue_amount_minor, scaleFor(c.currency_code), c.currency_code)})
                      </p>
                    )}
                  </button>
                ))}
              </div>
            </div>

            {/* Right column: Selected Contract Detail, Deposit (M28), Installments */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-5">
              {!selectedContract ? (
                <p className="text-xs text-slate-500">{dict.m38SelectRun}</p>
              ) : (
                <>
                  <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-4">
                    <div>
                      <h3 className="text-base font-bold">{selectedContract.contract_number}</h3>
                      <p
                        className="text-xs text-slate-500 mt-1"
                        data-testid="rental-contract-status-badge"
                        data-status={selectedContract.status}
                      >
                        {formatDomainCodeLabel(selectedContract.status, locale)} ·{" "}
                        {formatDomainCodeLabel(selectedContract.lease_type, locale)} ·{" "}
                        {selectedContract.asset_code} — {selectedContract.asset_name} ·{" "}
                        {selectedContract.tenant_name}
                      </p>
                      {selectedContract.guarantor_name && (
                        <p className="text-xs text-slate-500 mt-1">
                          {dict.m39GuarantorName}: {selectedContract.guarantor_name} ({selectedContract.guarantor_phone ?? "—"})
                        </p>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-2 text-xs">
                      {selectedContract.status === "draft" && canApproveLifecycle && (
                        <button
                          type="button"
                          data-testid="rental-contract-activate"
                          disabled={!isOnline || busy}
                          onClick={() => void handleActivate()}
                          className="min-h-[38px] rounded bg-[#881C2D] px-3 text-white font-semibold inline-flex items-center gap-1.5"
                        >
                          <BadgeCheck className="h-4 w-4" />
                          {dict.m39Activate}
                        </button>
                      )}
                      {selectedContract.status === "active" && canApproveLifecycle && (
                        <>
                          <button
                            type="button"
                            data-testid="rental-contract-close"
                            disabled={!isOnline || busy}
                            onClick={() => void handleClose()}
                            className="min-h-[38px] rounded border px-3 font-semibold"
                          >
                            {dict.m39Close}
                          </button>
                          <div className="flex items-center gap-1">
                            <input
                              data-testid="rental-contract-terminate-reason"
                              value={terminationReason}
                              onChange={(e) => setTerminationReason(e.target.value)}
                              placeholder={dict.m39Terminate}
                              className="rounded border px-2 py-1.5 bg-transparent text-xs"
                            />
                            <button
                              type="button"
                              data-testid="rental-contract-terminate"
                              disabled={!isOnline || busy || terminationReason.trim().length < 2}
                              onClick={() => void handleTerminate()}
                              className="min-h-[38px] rounded border border-rose-300 text-rose-700 px-3 font-semibold"
                            >
                              {dict.m39Terminate}
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Summary Metrics */}
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
                    <div className="rounded border p-3">
                      <p className="text-slate-500">{dict.m39SecurityDeposit}</p>
                      <p className="font-semibold tabular-nums">
                        {formatMoney(selectedContract.security_deposit_minor, contractScale, selectedContract.currency_code)}
                      </p>
                    </div>
                    <div className="rounded border p-3">
                      <p className="text-slate-500">{dict.m39DepositCollect}</p>
                      <p className="font-semibold tabular-nums" data-testid="rental-deposit-held">
                        {formatMoney(selectedContract.deposit_held_minor, contractScale, selectedContract.currency_code)}
                      </p>
                    </div>
                    <div className="rounded border p-3">
                      <p className="text-slate-500">{dict.m38Gross}</p>
                      <p className="font-semibold tabular-nums">
                        {formatMoney(selectedContract.total_due_minor, contractScale, selectedContract.currency_code)}
                      </p>
                    </div>
                    <div className="rounded border p-3">
                      <p className="text-slate-500">{dict.m38Paid}</p>
                      <p className="font-semibold tabular-nums">
                        {formatMoney(selectedContract.total_collected_minor, contractScale, selectedContract.currency_code)}
                      </p>
                    </div>
                  </div>

                  <RentalMaintenanceRecordsSection
                    locale={locale}
                    apiClient={apiClient}
                    accountingEntityId={aeId}
                    contractId={selectedContract.id}
                    currencyCode={selectedContract.currency_code}
                    currencyScale={currencies.find((currency) => currency.code === selectedContract.currency_code)?.minor_unit_scale ?? null}
                    canRead={canRead}
                    canManage={canUpdateAsset && selectedContract.status === "active"}
                    isOnline={isOnline}
                    isActiveContract={selectedContract.status === "active"}
                  />

                  {/* Security Deposit Collect & Settle via M28 */}
                  {selectedContract.status === "active" && (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                      {canCollectCash && (
                        <form
                          data-testid="rental-deposit-collect-form"
                          onSubmit={(e) => void handleCollectDeposit(e)}
                          className="rounded-lg border p-3 space-y-2"
                        >
                          <h4 className="font-bold flex items-center gap-1.5">
                            <ShieldCheck className="h-4 w-4 text-[#881C2D]" />
                            {dict.m39DepositCollect}
                          </h4>
                          <div className="grid grid-cols-2 gap-2">
                            <label className="space-y-1">
                              <span>{dict.m38Period}</span>
                              <select
                                data-testid="rental-deposit-period"
                                value={depPeriodId}
                                onChange={(e) => setDepPeriodId(e.target.value)}
                                required
                                className="w-full rounded border p-1.5 bg-transparent"
                              >
                                <option value="">{dict.m38ChoosePeriod}</option>
                                {openPeriods.map((p) => (
                                  <option key={p.id} value={p.id}>
                                    {p.period_code}
                                  </option>
                                ))}
                              </select>
                            </label>
                            <label className="space-y-1">
                              <span>{dict.colDate}</span>
                              <input
                                data-testid="rental-deposit-date"
                                type="date"
                                value={depDate}
                                onChange={(e) => setDepDate(e.target.value)}
                                required
                                className="w-full rounded border p-1.5 bg-transparent"
                              />
                            </label>
                            <label className="space-y-1">
                              <span>{dict.m39SecurityDeposit}</span>
                              <input
                                data-testid="rental-deposit-amount"
                                inputMode="numeric"
                                value={depAmountMinor}
                                onChange={(e) => setDepAmountMinor(e.target.value)}
                                placeholder={selectedContract.security_deposit_minor}
                                required
                                className="w-full rounded border p-1.5 bg-transparent"
                              />
                            </label>
                            <label className="space-y-1">
                              <span>{dict.colRate}</span>
                              <input
                                data-testid="rental-deposit-rate"
                                value={depRate}
                                onChange={(e) => setDepRate(e.target.value)}
                                required
                                className="w-full rounded border p-1.5 bg-transparent"
                              />
                            </label>
                            <label className="space-y-1">
                              <span>{dict.m38Source}</span>
                              <select
                                data-testid="rental-deposit-source"
                                value={depSource}
                                onChange={(e) => setDepSource(e.target.value as "cash" | "bank")}
                                className="w-full rounded border p-1.5 bg-transparent"
                              >
                                <option value="cash">{dict.cash}</option>
                                <option value="bank">{dict.bank}</option>
                              </select>
                            </label>
                            {depSource === "cash" ? (
                              <label className="space-y-1">
                                <span>{dict.m38CashAccount}</span>
                                <select
                                  data-testid="rental-deposit-cash-acc"
                                  value={depCashAccId}
                                  onChange={(e) => setDepCashAccId(e.target.value)}
                                  required
                                  className="w-full rounded border p-1.5 bg-transparent"
                                >
                                  <option value="">{dict.m38ChooseAccount}</option>
                                  {matchingDepositCash.map((a) => (
                                    <option key={a.id} value={a.id}>
                                      {a.code} — {a.name}
                                    </option>
                                  ))}
                                </select>
                              </label>
                            ) : (
                              <label className="space-y-1">
                                <span>{dict.m38BankAccount}</span>
                                <select
                                  data-testid="rental-deposit-bank-acc"
                                  value={depBankAccId}
                                  onChange={(e) => setDepBankAccId(e.target.value)}
                                  required
                                  className="w-full rounded border p-1.5 bg-transparent"
                                >
                                  <option value="">{dict.m38ChooseAccount}</option>
                                  {matchingDepositBank.map((a) => (
                                    <option key={a.id} value={a.id}>
                                      {a.code} — {a.name}
                                    </option>
                                  ))}
                                </select>
                              </label>
                            )}
                          </div>
                          <button
                            type="submit"
                            data-testid="rental-deposit-collect-submit"
                            disabled={!isOnline || busy || !depPeriodId || !isPositiveMinor(depAmountMinor)}
                            className="min-h-[36px] rounded bg-[#881C2D] px-3 text-white font-semibold"
                          >
                            {dict.m39DepositCollect}
                          </button>
                        </form>
                      )}

                      {(canRefundPayment || canPostAccrualOrForfeit) && (
                        <form
                          data-testid="rental-deposit-settle-form"
                          onSubmit={(e) => void handleSettleDeposit(e)}
                          className="rounded-lg border p-3 space-y-2"
                        >
                          <h4 className="font-bold flex items-center gap-1.5">
                            <Coins className="h-4 w-4 text-[#881C2D]" />
                            {dict.m39DepositSettle}
                          </h4>
                          <div className="grid grid-cols-2 gap-2">
                            <label className="space-y-1">
                              <span>{dict.m38Period}</span>
                              <select
                                data-testid="rental-settle-period"
                                value={settlePeriodId}
                                onChange={(e) => setSettlePeriodId(e.target.value)}
                                required
                                className="w-full rounded border p-1.5 bg-transparent"
                              >
                                <option value="">{dict.m38ChoosePeriod}</option>
                                {openPeriods.map((p) => (
                                  <option key={p.id} value={p.id}>
                                    {p.period_code}
                                  </option>
                                ))}
                              </select>
                            </label>
                            <label className="space-y-1">
                              <span>{dict.colDate}</span>
                              <input
                                data-testid="rental-settle-date"
                                type="date"
                                value={settleDate}
                                onChange={(e) => setSettleDate(e.target.value)}
                                required
                                className="w-full rounded border p-1.5 bg-transparent"
                              />
                            </label>
                            <label className="space-y-1">
                              <span>{dict.m39RefundAmount}</span>
                              <input
                                data-testid="rental-settle-refund"
                                inputMode="numeric"
                                value={settleRefundMinor}
                                onChange={(e) => setSettleRefundMinor(e.target.value)}
                                className="w-full rounded border p-1.5 bg-transparent"
                              />
                            </label>
                            <label className="space-y-1">
                              <span>{dict.m39ForfeitAmount}</span>
                              <input
                                data-testid="rental-settle-forfeit"
                                inputMode="numeric"
                                value={settleForfeitMinor}
                                onChange={(e) => setSettleForfeitMinor(e.target.value)}
                                className="w-full rounded border p-1.5 bg-transparent"
                              />
                            </label>
                            <label className="space-y-1">
                              <span>{dict.colRate}</span>
                              <input
                                data-testid="rental-settle-rate"
                                value={settleRate}
                                onChange={(e) => setSettleRate(e.target.value)}
                                required
                                className="w-full rounded border p-1.5 bg-transparent"
                              />
                            </label>
                            <label className="space-y-1">
                              <span>{dict.m38Source}</span>
                              <select
                                data-testid="rental-settle-source"
                                value={settleSource}
                                onChange={(e) => setSettleSource(e.target.value as "cash" | "bank")}
                                className="w-full rounded border p-1.5 bg-transparent"
                              >
                                <option value="cash">{dict.cash}</option>
                                <option value="bank">{dict.bank}</option>
                              </select>
                            </label>
                            {settleSource === "cash" ? (
                              <label className="space-y-1 col-span-2">
                                <span>{dict.m38CashAccount}</span>
                                <select
                                  data-testid="rental-settle-cash-acc"
                                  value={settleCashAccId}
                                  onChange={(e) => setSettleCashAccId(e.target.value)}
                                  className="w-full rounded border p-1.5 bg-transparent"
                                >
                                  <option value="">{dict.m38ChooseAccount}</option>
                                  {matchingDepositCash.map((a) => (
                                    <option key={a.id} value={a.id}>
                                      {a.code} — {a.name}
                                    </option>
                                  ))}
                                </select>
                              </label>
                            ) : (
                              <label className="space-y-1 col-span-2">
                                <span>{dict.m38BankAccount}</span>
                                <select
                                  data-testid="rental-settle-bank-acc"
                                  value={settleBankAccId}
                                  onChange={(e) => setSettleBankAccId(e.target.value)}
                                  className="w-full rounded border p-1.5 bg-transparent"
                                >
                                  <option value="">{dict.m38ChooseAccount}</option>
                                  {matchingDepositBank.map((a) => (
                                    <option key={a.id} value={a.id}>
                                      {a.code} — {a.name}
                                    </option>
                                  ))}
                                </select>
                              </label>
                            )}
                          </div>
                          <button
                            type="submit"
                            data-testid="rental-settle-submit"
                            disabled={!isOnline || busy || !settlePeriodId}
                            className="min-h-[36px] rounded bg-[#881C2D] px-3 text-white font-semibold"
                          >
                            {dict.m39DepositSettle}
                          </button>
                        </form>
                      )}
                    </div>
                  )}

                  {/* Installment Controls & Table */}
                  <div className="space-y-3 text-xs">
                    <h4 className="font-bold">{dict.m39Installments}</h4>
                    <div className="grid grid-cols-2 md:grid-cols-6 gap-2 rounded-lg border p-3">
                      <label className="space-y-1">
                        <span>{dict.m38Period}</span>
                        <select
                          data-testid="rental-inst-period"
                          value={instPeriodId}
                          onChange={(e) => setInstPeriodId(e.target.value)}
                          className="w-full rounded border p-1.5 bg-transparent"
                        >
                          <option value="">{dict.m38ChoosePeriod}</option>
                          {openPeriods.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.period_code}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="space-y-1">
                        <span>{dict.colDate}</span>
                        <input
                          data-testid="rental-inst-date"
                          type="date"
                          value={instDate}
                          onChange={(e) => setInstDate(e.target.value)}
                          className="w-full rounded border p-1.5 bg-transparent"
                        />
                      </label>
                      <label className="space-y-1">
                        <span>{dict.colRate}</span>
                        <input
                          data-testid="rental-inst-rate"
                          value={instRate}
                          onChange={(e) => setInstRate(e.target.value)}
                          className="w-full rounded border p-1.5 bg-transparent"
                        />
                      </label>
                      <label className="space-y-1">
                        <span>{dict.m38Source}</span>
                        <select
                          data-testid="rental-inst-source"
                          value={instSource}
                          onChange={(e) => setInstSource(e.target.value as "cash" | "bank")}
                          className="w-full rounded border p-1.5 bg-transparent"
                        >
                          <option value="cash">{dict.cash}</option>
                          <option value="bank">{dict.bank}</option>
                        </select>
                      </label>
                      {instSource === "cash" ? (
                        <label className="space-y-1">
                          <span>{dict.m38CashAccount}</span>
                          <select
                            data-testid="rental-inst-cash-acc"
                            value={instCashAccId}
                            onChange={(e) => setInstCashAccId(e.target.value)}
                            className="w-full rounded border p-1.5 bg-transparent"
                          >
                            <option value="">{dict.m38ChooseAccount}</option>
                            {matchingDepositCash.map((a) => (
                              <option key={a.id} value={a.id}>
                                {a.code} — {a.name}
                              </option>
                            ))}
                          </select>
                        </label>
                      ) : (
                        <label className="space-y-1">
                          <span>{dict.m38BankAccount}</span>
                          <select
                            data-testid="rental-inst-bank-acc"
                            value={instBankAccId}
                            onChange={(e) => setInstBankAccId(e.target.value)}
                            className="w-full rounded border p-1.5 bg-transparent"
                          >
                            <option value="">{dict.m38ChooseAccount}</option>
                            {matchingDepositBank.map((a) => (
                              <option key={a.id} value={a.id}>
                                {a.code} — {a.name}
                              </option>
                            ))}
                          </select>
                        </label>
                      )}
                      <label className="space-y-1">
                        <span>{dict.m39Collect}</span>
                        <input
                          data-testid="rental-inst-collect-amount"
                          inputMode="numeric"
                          value={instCollectAmount}
                          onChange={(e) => setInstCollectAmount(e.target.value)}
                          placeholder="Full remaining"
                          className="w-full rounded border p-1.5 bg-transparent"
                        />
                      </label>
                    </div>

                    {canApproveLifecycle && (
                      <label className="block max-w-md space-y-1">
                        <span>{dict.m39Waive}</span>
                        <input
                          data-testid="rental-inst-waive-reason"
                          value={instWaiveReason}
                          onChange={(e) => setInstWaiveReason(e.target.value)}
                          placeholder={dict.m39Waive}
                          className="w-full rounded border p-1.5 bg-transparent"
                        />
                      </label>
                    )}

                    <div className="overflow-x-auto">
                      <table className="w-full text-xs">
                        <thead>
                          <tr className="border-b text-start">
                            <th className="p-2">#</th>
                            <th className="p-2">{dict.colDate}</th>
                            <th className="p-2">{dict.m38Gross}</th>
                            <th className="p-2">{dict.m38Paid}</th>
                            <th className="p-2">{dict.m37Status}</th>
                            <th className="p-2">{dict.m39Accrue} / {dict.m39Collect}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {selectedContract.installments.map((inst) => (
                            <tr
                              key={inst.id}
                              data-testid={`rental-inst-row-${inst.id}`}
                              data-status={inst.status}
                              className="border-b border-slate-100 dark:border-slate-800"
                            >
                              <td className="p-2">{inst.installment_no}</td>
                              <td className="p-2 font-mono">{inst.due_date}</td>
                              <td className="p-2 tabular-nums">
                                {formatMoney(inst.amount_due_minor, contractScale, selectedContract.currency_code)}
                              </td>
                              <td className="p-2 tabular-nums">
                                {formatMoney(inst.amount_collected_minor, contractScale, selectedContract.currency_code)}
                              </td>
                              <td className="p-2">{formatDomainCodeLabel(inst.status, locale)}</td>
                              <td className="p-2 flex flex-wrap gap-1.5">
                                {selectedContract.status === "active" &&
                                  !inst.journal_entry_id &&
                                  inst.status === "due" &&
                                  canPostAccrualOrForfeit && (
                                    <button
                                      type="button"
                                      data-testid={`rental-inst-accrue-${inst.id}`}
                                      disabled={!isOnline || busy || !instPeriodId}
                                      onClick={() => void handleAccrueInstallment(inst)}
                                      className="rounded border px-2 py-1"
                                    >
                                      {dict.m39Accrue}
                                    </button>
                                  )}
                                {selectedContract.status === "active" &&
                                  Boolean(inst.journal_entry_id) &&
                                  (inst.status === "due" || inst.status === "partial") &&
                                  canCollectCash && (
                                    <button
                                      type="button"
                                      data-testid={`rental-inst-collect-${inst.id}`}
                                      disabled={
                                        !isOnline ||
                                        busy ||
                                        !instPeriodId ||
                                        (instSource === "cash" ? !instCashAccId : !instBankAccId)
                                      }
                                      onClick={() => void handleCollectInstallment(inst)}
                                      className="rounded bg-[#881C2D] px-2 py-1 text-white"
                                    >
                                      {dict.m39Collect}
                                    </button>
                                  )}
                                {selectedContract.status === "active" &&
                                  !inst.journal_entry_id &&
                                  inst.status === "due" &&
                                  canApproveLifecycle && (
                                    <button
                                      type="button"
                                      data-testid={`rental-inst-waive-${inst.id}`}
                                      disabled={!isOnline || busy || instWaiveReason.trim().length < 2}
                                      onClick={() => void handleWaiveInstallment(inst)}
                                      className="rounded border px-2 py-1"
                                    >
                                      {dict.m39Waive}
                                    </button>
                                  )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
