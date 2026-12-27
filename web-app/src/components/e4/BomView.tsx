import React, {
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import type {
  BomItem,
  BomLineItem,
  BomLookupOptions,
  CreateBomPayload,
  EntityContextData,
  MizanWebApiClient,
} from "../../api/mizanApiClient";
import type { ActiveTenantContext } from "../../domain/onlineOnlyGuard";
import type { Dictionary, LocaleCode } from "../../domain/i18n";

interface Props {
  readonly locale: LocaleCode;
  readonly dict: Dictionary;
  readonly isOnline: boolean;
  readonly tenantContext: ActiveTenantContext;
  readonly entityContext?: EntityContextData | null;
  readonly apiClient: MizanWebApiClient;
}

const INT64_MAX = 9223372036854775807n;

function isPositiveInt64(value: string): boolean {
  if (!/^(0|[1-9]\d*)$/.test(value)) return false;
  try {
    const quantity = BigInt(value);
    return quantity > 0n && quantity <= INT64_MAX;
  } catch {
    return false;
  }
}

function emptyLine(): BomLineItem {
  return {
    component_item_id: "",
    line_no: 1,
    required_qty_scaled: "1",
    unit_scale: 0,
  };
}

export const BomView: React.FC<Props> = ({
  locale,
  dict: _dict,
  isOnline,
  tenantContext,
  entityContext,
  apiClient,
}) => {
  const isArabic = locale === "ar";
  const aeId = tenantContext.accountingEntityId.trim();
  const permissions = useMemo(
    () => new Set(entityContext?.actor.permissions ?? []),
    [entityContext?.actor.permissions]
  );
  const canRead = permissions.has("bom.read");
  const canCreate = permissions.has("bom.create");
  const canUpdate = permissions.has("bom.update");
  const canDeactivate = permissions.has("bom.deactivate");

  const [rows, setRows] = useState<readonly BomItem[]>([]);
  const [lookup, setLookup] = useState<BomLookupOptions>({
    items: [],
    boms: [],
  });
  const [search, setSearch] = useState("");
  const [activeFilter, setActiveFilter] = useState("all");
  const [code, setCode] = useState("");
  const [finishedItemId, setFinishedItemId] = useState("");
  const [outputQuantity, setOutputQuantity] = useState("1");
  const [unitScale, setUnitScale] = useState(0);
  const [notes, setNotes] = useState("");
  const [supersedesBomId, setSupersedesBomId] = useState("");
  const [lines, setLines] = useState<BomLineItem[]>([emptyLine()]);
  const [editingBomId, setEditingBomId] = useState("");
  const [editingUpdatedAtUtc, setEditingUpdatedAtUtc] = useState("");
  const [deactivatingBomId, setDeactivatingBomId] = useState("");
  const [deactivationReason, setDeactivationReason] = useState("");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!aeId || !isOnline || !canRead) return;

    setLoading(true);
    setError(null);
    try {
      const filters = {
        ...(activeFilter !== "all"
          ? { is_active: activeFilter === "active" }
          : {}),
        ...(search.trim() ? { search: search.trim() } : {}),
      };
      const result = await apiClient.listBoms(aeId, filters);
      if (!result.ok || !result.data) {
        throw new Error(result.errorMessage ?? "BOM_LOAD_FAILED");
      }
      setRows(result.data.items);
      if (canCreate || canUpdate) {
        const options = await apiClient.getBomLookupOptions(aeId);
        if (!options.ok || !options.data) {
          throw new Error(options.errorMessage ?? "BOM_LOOKUP_FAILED");
        }
        setLookup(options.data);
      }
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "BOM_LOAD_FAILED"
      );
    } finally {
      setLoading(false);
    }
  }, [
    aeId,
    isOnline,
    canRead,
    activeFilter,
    search,
    apiClient,
    canCreate,
    canUpdate,
  ]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  if (!canRead) return null;

  const resetForm = () => {
    setEditingBomId("");
    setEditingUpdatedAtUtc("");
    setCode("");
    setFinishedItemId("");
    setOutputQuantity("1");
    setUnitScale(0);
    setNotes("");
    setSupersedesBomId("");
    setLines([emptyLine()]);
  };

  const save = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const hasMissingComponent = lines.some(
      (line) => !line.component_item_id
    );
    const hasInvalidQuantity = lines.some(
      (line) => !isPositiveInt64(line.required_qty_scaled)
    );
    if (
      !isOnline ||
      !isPositiveInt64(outputQuantity) ||
      hasInvalidQuantity ||
      !finishedItemId ||
      hasMissingComponent ||
      !code.trim()
    ) {
      setError(
        isArabic
          ? "تحقق من الاتصال والأصناف والكميات الموجبة."
          : "Check the connection, items, and positive BIGINT quantities."
      );
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const normalizedLines = lines.map((line, index) => ({
        ...line,
        line_no: index + 1,
        unit_scale: unitScale,
      }));

      if (editingBomId) {
        const updated = await apiClient.updateBom(aeId, editingBomId, {
          bom_code: code.trim(),
          output_qty_scaled: outputQuantity,
          unit_scale: unitScale,
          notes,
          lines: normalizedLines,
          expected_updated_at_utc: editingUpdatedAtUtc,
        });
        if (!updated.ok) {
          throw new Error(updated.errorMessage ?? "BOM_SAVE_FAILED");
        }
      } else {
        const payload: CreateBomPayload = {
          bom_code: code.trim(),
          finished_item_id: finishedItemId,
          output_qty_scaled: outputQuantity,
          unit_scale: unitScale,
          notes,
          supersedes_bom_header_id: supersedesBomId || null,
          lines: normalizedLines,
        };
        const created = await apiClient.createBom(aeId, payload);
        if (!created.ok) {
          throw new Error(created.errorMessage ?? "BOM_SAVE_FAILED");
        }
      }

      resetForm();
      setNotice(isArabic ? "تم الحفظ." : "Saved.");
      await refresh();
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "BOM_SAVE_FAILED"
      );
    } finally {
      setSaving(false);
    }
  };

  const edit = (bom: BomItem) => {
    setEditingBomId(bom.id);
    setEditingUpdatedAtUtc(bom.updated_at_utc);
    setCode(bom.bom_code);
    setFinishedItemId(bom.finished_item_id);
    setOutputQuantity(bom.output_qty_scaled);
    setUnitScale(bom.unit_scale);
    setNotes(bom.notes ?? "");
    setLines(bom.lines.map((line) => ({ ...line })));
  };

  const deactivate = async () => {
    if (!deactivationReason.trim() || deactivationReason.trim().length < 3) {
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const selectedBom = rows.find((bom) => bom.id === deactivatingBomId);
      if (!selectedBom) {
        throw new Error("BOM_NOT_FOUND_FOR_DEACTIVATION");
      }
      const deactivated = await apiClient.deactivateBom(
        aeId,
        deactivatingBomId,
        deactivationReason.trim(),
        selectedBom.updated_at_utc
      );
      if (!deactivated.ok) {
        throw new Error(deactivated.errorMessage ?? "BOM_DEACTIVATE_FAILED");
      }
      setDeactivatingBomId("");
      setDeactivationReason("");
      setNotice(
        isArabic ? "تم التعطيل والتجميد." : "Deactivated and frozen."
      );
      await refresh();
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "BOM_DEACTIVATE_FAILED"
      );
    } finally {
      setSaving(false);
    }
  };

  const addLine = () => {
    setLines((current) => [
      ...current,
      { ...emptyLine(), line_no: current.length + 1 },
    ]);
  };

  const updateLine = (
    index: number,
    changes: Partial<BomLineItem>
  ) => {
    setLines((current) =>
      current.map((line, lineIndex) =>
        lineIndex === index ? { ...line, ...changes } : line
      )
    );
  };

  const removeLine = (index: number) => {
    setLines((current) =>
      current
        .filter((_, lineIndex) => lineIndex !== index)
        .map((line, lineIndex) => ({
          ...line,
          line_no: lineIndex + 1,
        }))
    );
  };

  const text = (arabic: string, english: string) =>
    isArabic ? arabic : english;

  return (
    <section
      data-testid="m42-bom-view"
      dir={isArabic ? "rtl" : "ltr"}
      className="space-y-4"
    >
      <header className="flex items-center justify-between">
        <div>
          <h2 className="text-xl font-bold">
            {text("قوائم مكونات التصنيع", "Bill of Materials")}
          </h2>
          <p className="text-xs text-slate-500">
            M42 ·{" "}
            {text(
              "دون أثر مخزني أو محاسبي",
              "No inventory or accounting side effects"
            )}
          </p>
        </div>
        <button
          data-testid="m42-refresh"
          type="button"
          disabled={!isOnline || loading}
          onClick={() => void refresh()}
          className="rounded border px-3 py-2"
        >
          {text("تحديث", "Refresh")}
        </button>
      </header>

      {!isOnline && (
        <p
          data-testid="m42-offline"
          className="rounded border p-3 text-sm"
        >
          {text(
            "الوحدة تتطلب اتصالاً مباشراً.",
            "Online connection required."
          )}
        </p>
      )}
      {error && (
        <p role="alert" data-testid="m42-error" className="text-sm text-red-700">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" data-testid="m42-notice">
          {notice}
        </p>
      )}

      <div className="flex gap-2">
        <input
          data-testid="m42-search"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          placeholder={text("بحث", "Search")}
          className="rounded border p-2"
        />
        <select
          data-testid="m42-active-filter"
          value={activeFilter}
          onChange={(event) => setActiveFilter(event.target.value)}
          className="rounded border p-2"
        >
          <option value="all">{text("الكل", "All")}</option>
          <option value="active">{text("نشطة", "Active")}</option>
          <option value="inactive">{text("معطلة", "Inactive")}</option>
        </select>
      </div>

      <div className="space-y-2">
        {rows.map((bom) => (
          <article
            key={bom.id}
            data-testid={`m42-bom-${bom.id}`}
            className="rounded border p-3"
          >
            <div className="flex justify-between gap-2">
              <strong>
                {bom.bom_code} · v{bom.version_number}
              </strong>
              <div className="flex gap-2">
                {bom.is_active && canUpdate && (
                  <button
                    data-testid={`m42-edit-${bom.id}`}
                    onClick={() => edit(bom)}
                    className="rounded border px-2"
                  >
                    {text("تعديل", "Edit")}
                  </button>
                )}
                {bom.is_active && canDeactivate && (
                  <button
                    data-testid={`m42-deactivate-${bom.id}`}
                    onClick={() => setDeactivatingBomId(bom.id)}
                    className="rounded border px-2"
                  >
                    {text("تعطيل", "Deactivate")}
                  </button>
                )}
              </div>
            </div>
            <p className="text-xs">
              {bom.is_active
                ? text("نشطة", "Active")
                : text("معطلة", "Inactive")}{" "}
              · {bom.output_qty_scaled}
            </p>
            <ul className="list-disc pl-5 text-sm">
              {bom.lines.map((line) => (
                <li key={line.line_no}>
                  {lookup.items.find(
                    (item) => item.id === line.component_item_id
                  )?.sku ?? line.component_item_id}
                  : {line.required_qty_scaled}
                </li>
              ))}
            </ul>
            {bom.deactivation_reason && (
              <p className="text-xs text-slate-500">
                {bom.deactivation_reason}
              </p>
            )}
          </article>
        ))}
      </div>

      {(canCreate || canUpdate) && (
        <form onSubmit={save} className="space-y-3 rounded border p-4">
          <h3 className="font-semibold">
            {editingBomId
              ? text("تعديل BOM", "Edit BOM")
              : text("إنشاء BOM / إصدار جديد", "Create BOM / New version")}
          </h3>

          <div className="grid gap-2 sm:grid-cols-2">
            <label className="text-xs">
              {text("رمز BOM", "BOM code")}
              <input
                required
                data-testid="m42-code"
                value={code}
                onChange={(event) => setCode(event.target.value)}
                className="block w-full rounded border p-2"
              />
            </label>

            <label className="text-xs">
              {text("الصنف النهائي", "Finished item")}
              <select
                required
                disabled={Boolean(editingBomId)}
                data-testid="m42-finished-item"
                value={finishedItemId}
                onChange={(event) => setFinishedItemId(event.target.value)}
                className="block w-full rounded border p-2"
              >
                <option value="">{text("اختر", "Select")}</option>
                {lookup.items.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.sku} — {item.name}
                  </option>
                ))}
              </select>
            </label>

            <label className="text-xs">
              {text("كمية الناتج BIGINT", "Output quantity BIGINT")}
              <input
                required
                inputMode="numeric"
                data-testid="m42-output-qty"
                value={outputQuantity}
                onChange={(event) => setOutputQuantity(event.target.value)}
                className="block w-full rounded border p-2"
              />
            </label>

            <label className="text-xs">
              {text("مقياس الوحدة", "Unit scale")}
              <select
                data-testid="m42-unit-scale"
                value={unitScale}
                onChange={(event) =>
                  setUnitScale(Number.parseInt(event.target.value, 10))
                }
                className="block w-full rounded border p-2"
              >
                {[0, 1, 2, 3, 4, 5, 6].map((scale) => (
                  <option key={scale} value={scale}>
                    {scale}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {!editingBomId && (
            <label className="block text-xs">
              {text("الإصدار السابق", "Supersedes")}
              <select
                data-testid="m42-supersedes"
                value={supersedesBomId}
                onChange={(event) => setSupersedesBomId(event.target.value)}
                className="block w-full rounded border p-2"
              >
                <option value="">{text("إصدار أول", "Initial version")}</option>
                {lookup.boms
                  .filter((bom) => bom.finished_item_id === finishedItemId)
                  .map((bom) => (
                    <option key={bom.id} value={bom.id}>
                      {bom.bom_code} v{bom.version_number}
                    </option>
                  ))}
              </select>
            </label>
          )}

          <label className="block text-xs">
            {text("ملاحظات", "Notes")}
            <textarea
              data-testid="m42-notes"
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              className="block w-full rounded border p-2"
            />
          </label>

          <div className="space-y-2">
            <div className="flex justify-between">
              <strong>{text("المكونات", "Components")}</strong>
              <button
                type="button"
                data-testid="m42-add-line"
                onClick={addLine}
                className="rounded border px-2"
              >
                {text("إضافة", "Add")}
              </button>
            </div>

            {lines.map((line, index) => (
              <div
                key={index}
                className="grid gap-2 sm:grid-cols-[2fr_1fr_auto]"
              >
                <select
                  required
                  data-testid={`m42-component-${index}`}
                  value={line.component_item_id}
                  onChange={(event) =>
                    updateLine(index, {
                      component_item_id: event.target.value,
                    })
                  }
                  className="rounded border p-2"
                >
                  <option value="">{text("مكون", "Component")}</option>
                  {lookup.items.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.sku} — {item.name}
                    </option>
                  ))}
                </select>

                <input
                  required
                  inputMode="numeric"
                  data-testid={`m42-component-qty-${index}`}
                  value={line.required_qty_scaled}
                  onChange={(event) =>
                    updateLine(index, {
                      required_qty_scaled: event.target.value,
                    })
                  }
                  className="rounded border p-2"
                />

                <button
                  type="button"
                  data-testid={`m42-remove-line-${index}`}
                  disabled={lines.length === 1}
                  onClick={() => removeLine(index)}
                  className="rounded border px-2"
                >
                  {text("حذف", "Remove")}
                </button>
              </div>
            ))}
          </div>

          <div className="flex gap-2">
            <button
              type="submit"
              data-testid="m42-save"
              disabled={
                saving || !isOnline || (!editingBomId && !canCreate)
              }
              className="rounded bg-[#881C2D] px-4 py-2 text-white"
            >
              {text("حفظ", "Save")}
            </button>
            {editingBomId && (
              <button
                type="button"
                data-testid="m42-cancel-edit"
                onClick={resetForm}
                className="rounded border px-4 py-2"
              >
                {text("إلغاء", "Cancel")}
              </button>
            )}
          </div>
        </form>
      )}

      {deactivatingBomId && (
        <div role="dialog" aria-modal="true" className="space-y-2 rounded border p-4">
          <label>
            {text("سبب التعطيل", "Deactivation reason")}
            <textarea
              data-testid="m42-deactivation-reason"
              value={deactivationReason}
              onChange={(event) => setDeactivationReason(event.target.value)}
              className="block w-full rounded border p-2"
            />
          </label>
          <button
            type="button"
            data-testid="m42-confirm-deactivate"
            disabled={saving || deactivationReason.trim().length < 3}
            onClick={() => void deactivate()}
            className="rounded bg-[#881C2D] px-3 py-2 text-white"
          >
            {text("تأكيد", "Confirm")}
          </button>
          <button
            type="button"
            onClick={() => setDeactivatingBomId("")}
            className="rounded border px-3 py-2"
          >
            {text("إلغاء", "Cancel")}
          </button>
        </div>
      )}

      {loading && (
        <p className="text-xs">{text("جارٍ التحميل", "Loading")}</p>
      )}
    </section>
  );
};
