"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Check, ChevronsUpDown, Loader2, Plus, Search, X } from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { normalizeMasterName } from "@/lib/master-data-normalize";

export interface MasterOption {
  id: string;
  name: string;
  isActive?: boolean;
  logoUrl?: string | null;
  industry?: string | null;
  position?: string | null;
  phone?: string | null;
  email?: string | null;
  isPrimary?: boolean;
  basePrice?: number | null;
  defaultDeliverables?: string | null;
  defaultViewsGuarantee?: number | null;
  type?: "INTERNAL" | "EXTERNAL";
  nickname?: string | null;
  description?: string | null;
}

interface MasterComboboxProps {
  endpoint: string | null;
  value: string | null;
  selectedLabel?: string | null;
  onChange: (id: string | null, item: MasterOption | null) => void;
  placeholder?: string;
  searchPlaceholder?: string;
  emptyText?: string;
  allowCreate?: boolean;
  createLabel?: string;
  buildCreatePayload?: (name: string) => Record<string, unknown>;
  renderMeta?: (item: MasterOption) => string | null;
  disabled?: boolean;
  clearable?: boolean;
  className?: string;
}

export function MasterCombobox({
  endpoint,
  value,
  selectedLabel,
  onChange,
  placeholder = "— Pilih —",
  searchPlaceholder = "Cari...",
  emptyText = "Tidak ada data aktif",
  allowCreate = false,
  createLabel = "Tambah baru",
  buildCreatePayload,
  renderMeta,
  disabled = false,
  clearable = true,
  className,
}: MasterComboboxProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [items, setItems] = useState<MasterOption[]>([]);
  const [loading, setLoading] = useState(false);
  const [creating, setCreating] = useState(false);

  const fetchItems = useCallback(
    async (search: string) => {
      if (!endpoint) {
        setItems([]);
        return;
      }
      setLoading(true);
      try {
        const params = new URLSearchParams({ active: "true" });
        if (search.trim()) params.set("q", search.trim());
        const res = await fetch(`${endpoint}?${params.toString()}`);
        if (!res.ok) throw new Error("Gagal memuat master data");
        const data = await res.json();
        setItems(Array.isArray(data.items) ? data.items : []);
      } catch {
        setItems([]);
      } finally {
        setLoading(false);
      }
    },
    [endpoint]
  );

  // Muat daftar awal ketika endpoint berubah atau dropdown dibuka
  useEffect(() => {
    if (!open || !endpoint) return;
    const timer = window.setTimeout(() => {
      void fetchItems(query);
    }, 150);
    return () => window.clearTimeout(timer);
  }, [open, query, endpoint, fetchItems]);

  // Tutup saat klik di luar
  useEffect(() => {
    if (!open) return;
    function handleOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, [open]);

  // Fokus ke input pencarian saat dibuka
  useEffect(() => {
    if (open) {
      const t = window.setTimeout(() => inputRef.current?.focus(), 20);
      return () => window.clearTimeout(t);
    }
  }, [open]);

  const selectedItem = items.find((it) => it.id === value) ?? null;
  const displayLabel = selectedItem?.name ?? selectedLabel ?? null;

  const trimmedQuery = query.trim();
  const normalizedQuery = normalizeMasterName(trimmedQuery);
  const exactExists =
    normalizedQuery.length > 0 &&
    items.some((it) => normalizeMasterName(it.name) === normalizedQuery);
  const canQuickCreate =
    allowCreate && !!endpoint && trimmedQuery.length > 0 && !exactExists && !creating;

  async function handleQuickCreate() {
    if (!endpoint || !trimmedQuery || creating) return;
    setCreating(true);
    try {
      const payload = buildCreatePayload
        ? buildCreatePayload(trimmedQuery)
        : { name: trimmedQuery };
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Gagal menambah data baru");
      }
      const created: MasterOption = data.item;
      setItems((prev) => [created, ...prev]);
      onChange(created.id, created);
      setQuery("");
      setOpen(false);
      toast.success(`"${created.name}" ditambahkan ke Master Data`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal menambah data baru");
    } finally {
      setCreating(false);
    }
  }

  const isDisabled = disabled || !endpoint;

  return (
    <div ref={containerRef} className={cn("relative", className)}>
      <div className="relative flex items-center">
        <button
          type="button"
          disabled={isDisabled}
          onClick={() => setOpen((prev) => !prev)}
          aria-expanded={open}
          className={cn(
            "flex w-full items-center justify-between rounded-md border bg-background px-3 py-2 text-sm text-left transition-colors",
            "hover:bg-muted/40 focus:outline-none focus:ring-2 focus:ring-ring",
            "disabled:cursor-not-allowed disabled:opacity-50",
            clearable && value && !isDisabled ? "pr-14" : "pr-9"
          )}
        >
          <span className={cn("truncate", !displayLabel && "text-muted-foreground")}>
            {displayLabel || placeholder}
          </span>
        </button>

        <div className="absolute right-2 flex items-center gap-1">
          {clearable && value && !isDisabled && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onChange(null, null);
              }}
              aria-label="Hapus pilihan"
              className="rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
          <ChevronsUpDown className="h-4 w-4 text-muted-foreground pointer-events-none" />
        </div>
      </div>

      {open && !isDisabled && (
        <div className="absolute z-50 mt-1 w-full rounded-md border bg-popover text-popover-foreground shadow-md">
          <div className="flex items-center border-b px-2.5 py-1.5 gap-2">
            <Search className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") setOpen(false);
                if (e.key === "Enter" && canQuickCreate) {
                  e.preventDefault();
                  void handleQuickCreate();
                }
              }}
              placeholder={searchPlaceholder}
              className="w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"
            />
            {loading && <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground shrink-0" />}
          </div>

          <div className="max-h-60 overflow-y-auto p-1">
            {items.length === 0 && !loading && (
              <div className="px-2.5 py-3 text-center text-xs text-muted-foreground">
                {emptyText}
              </div>
            )}

            {items.map((item) => {
              const isSelected = item.id === value;
              const meta = renderMeta?.(item);
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    onChange(item.id, item);
                    setOpen(false);
                    setQuery("");
                  }}
                  className={cn(
                    "flex w-full items-center justify-between gap-2 rounded-sm px-2.5 py-1.5 text-left text-sm transition-colors",
                    isSelected ? "bg-accent text-accent-foreground font-medium" : "hover:bg-muted"
                  )}
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate flex items-center gap-1.5">
                      <span>{item.name}</span>
                      {item.isPrimary && (
                        <Badge variant="secondary" className="text-[10px] py-0 px-1.5">
                          Primary
                        </Badge>
                      )}
                    </div>
                    {meta && (
                      <div className="truncate text-xs text-muted-foreground">{meta}</div>
                    )}
                  </div>
                  {isSelected && <Check className="h-4 w-4 shrink-0 text-primary" />}
                </button>
              );
            })}

            {canQuickCreate && (
              <button
                type="button"
                onClick={() => void handleQuickCreate()}
                disabled={creating}
                className="mt-1 flex w-full items-center gap-2 rounded-sm border-t px-2.5 py-2 text-left text-sm text-primary hover:bg-muted"
              >
                {creating ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
                ) : (
                  <Plus className="h-3.5 w-3.5 shrink-0" />
                )}
                <span className="truncate">
                  {createLabel}: &quot;{trimmedQuery}&quot;
                </span>
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

interface MasterMultiComboboxProps {
  endpoint: string;
  values: string[];
  selectedItems?: Array<{ id: string; name: string }>;
  onChange: (ids: string[], items: Array<{ id: string; name: string }>) => void;
  placeholder?: string;
  searchPlaceholder?: string;
  allowCreate?: boolean;
  createLabel?: string;
  buildCreatePayload?: (name: string) => Record<string, unknown>;
  renderMeta?: (item: MasterOption) => string | null;
  disabled?: boolean;
  className?: string;
}

export function MasterMultiCombobox({
  endpoint,
  values,
  selectedItems = [],
  onChange,
  placeholder = "Pilih staf PIC...",
  searchPlaceholder = "Cari staf...",
  allowCreate = false,
  createLabel = "Tambah staf baru",
  buildCreatePayload,
  renderMeta,
  disabled = false,
  className,
}: MasterMultiComboboxProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [items, setItems] = useState<MasterOption[]>([]);
  const [loading, setLoading] = useState(false);
  const [creating, setCreating] = useState(false);

  const fetchItems = useCallback(
    async (search: string) => {
      setLoading(true);
      try {
        const params = new URLSearchParams({ active: "true" });
        if (search.trim()) params.set("q", search.trim());
        const res = await fetch(`${endpoint}?${params.toString()}`);
        if (!res.ok) throw new Error("Gagal memuat daftar staf");
        const data = await res.json();
        setItems(Array.isArray(data.items) ? data.items : []);
      } catch {
        setItems([]);
      } finally {
        setLoading(false);
      }
    },
    [endpoint]
  );

  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => {
      void fetchItems(query);
    }, 150);
    return () => window.clearTimeout(timer);
  }, [open, query, fetchItems]);

  useEffect(() => {
    if (!open) return;
    function handleOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, [open]);

  useEffect(() => {
    if (open) {
      const t = window.setTimeout(() => inputRef.current?.focus(), 20);
      return () => window.clearTimeout(t);
    }
  }, [open]);

  // Gabungkan nama dari selectedItems + items yang sudah di-fetch
  const nameById = new Map<string, string>();
  for (const s of selectedItems) nameById.set(s.id, s.name);
  for (const it of items) nameById.set(it.id, it.name);

  function toggleItem(item: { id: string; name: string }) {
    const exists = values.includes(item.id);
    const nextIds = exists
      ? values.filter((id) => id !== item.id)
      : [...values, item.id];
    const nextItems = nextIds.map((id) => ({
      id,
      name: id === item.id ? item.name : (nameById.get(id) ?? id),
    }));
    onChange(nextIds, nextItems);
  }

  const trimmedQuery = query.trim();
  const normalizedQuery = normalizeMasterName(trimmedQuery);
  const exactExists =
    normalizedQuery.length > 0 &&
    items.some((it) => normalizeMasterName(it.name) === normalizedQuery);
  const canQuickCreate =
    allowCreate && trimmedQuery.length > 0 && !exactExists && !creating;

  async function handleQuickCreate() {
    if (!trimmedQuery || creating) return;
    setCreating(true);
    try {
      const payload = buildCreatePayload
        ? buildCreatePayload(trimmedQuery)
        : { name: trimmedQuery, type: "EXTERNAL" };
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Gagal menambah staf");

      const created: MasterOption = data.item;
      setItems((prev) => [created, ...prev]);
      toggleItem({ id: created.id, name: created.name });
      setQuery("");
      toast.success(`Staf "${created.name}" ditambahkan ke Master Data`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal menambah staf");
    } finally {
      setCreating(false);
    }
  }

  return (
    <div ref={containerRef} className={cn("relative", className)}>
      <div
        role="button"
        tabIndex={disabled ? -1 : 0}
        onClick={() => !disabled && setOpen((prev) => !prev)}
        onKeyDown={(e) => {
          if (!disabled && (e.key === "Enter" || e.key === " ")) {
            e.preventDefault();
            setOpen((prev) => !prev);
          }
        }}
        className={cn(
          "flex min-h-10 w-full flex-wrap items-center gap-1.5 rounded-md border bg-background px-3 py-1.5 pr-9 text-sm transition-colors",
          disabled ? "cursor-not-allowed opacity-50" : "cursor-pointer hover:bg-muted/40"
        )}
      >
        {values.length === 0 ? (
          <span className="text-muted-foreground">{placeholder}</span>
        ) : (
          values.map((id) => (
            <Badge key={id} variant="secondary" className="gap-1 pr-1 font-normal">
              <span>{nameById.get(id) ?? id}</span>
              {!disabled && (
                <button
                  type="button"
                  aria-label={`Hapus ${nameById.get(id) ?? id}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleItem({ id, name: nameById.get(id) ?? id });
                  }}
                  className="rounded-full p-0.5 hover:bg-muted-foreground/20"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </Badge>
          ))
        )}
        <ChevronsUpDown className="absolute right-2.5 top-3 h-4 w-4 text-muted-foreground pointer-events-none" />
      </div>

      {open && !disabled && (
        <div className="absolute z-50 mt-1 w-full rounded-md border bg-popover text-popover-foreground shadow-md">
          <div className="flex items-center border-b px-2.5 py-1.5 gap-2">
            <Search className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") setOpen(false);
                if (e.key === "Enter" && canQuickCreate) {
                  e.preventDefault();
                  void handleQuickCreate();
                }
              }}
              placeholder={searchPlaceholder}
              className="w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"
            />
            {loading && <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground shrink-0" />}
          </div>

          <div className="max-h-60 overflow-y-auto p-1">
            {items.length === 0 && !loading && (
              <div className="px-2.5 py-3 text-center text-xs text-muted-foreground">
                Tidak ada staf aktif
              </div>
            )}

            {items.map((item) => {
              const checked = values.includes(item.id);
              const meta = renderMeta?.(item);
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => toggleItem({ id: item.id, name: item.name })}
                  className={cn(
                    "flex w-full items-center justify-between gap-2 rounded-sm px-2.5 py-1.5 text-left text-sm transition-colors",
                    checked ? "bg-accent text-accent-foreground font-medium" : "hover:bg-muted"
                  )}
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate flex items-center gap-1.5">
                      <span>{item.name}</span>
                      {item.type && (
                        <Badge variant="outline" className="text-[10px] py-0 px-1.5">
                          {item.type}
                        </Badge>
                      )}
                    </div>
                    {meta && (
                      <div className="truncate text-xs text-muted-foreground">{meta}</div>
                    )}
                  </div>
                  {checked && <Check className="h-4 w-4 shrink-0 text-primary" />}
                </button>
              );
            })}

            {canQuickCreate && (
              <button
                type="button"
                onClick={() => void handleQuickCreate()}
                disabled={creating}
                className="mt-1 flex w-full items-center gap-2 rounded-sm border-t px-2.5 py-2 text-left text-sm text-primary hover:bg-muted"
              >
                {creating ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
                ) : (
                  <Plus className="h-3.5 w-3.5 shrink-0" />
                )}
                <span className="truncate">
                  {createLabel}: &quot;{trimmedQuery}&quot;
                </span>
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
