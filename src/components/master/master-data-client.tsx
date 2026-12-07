"use client";

import { useCallback, useEffect, useState } from "react";
import type { Role } from "@prisma/client";
import {
  Building2,
  Users,
  Package as PackageIcon,
  Share2,
  Briefcase,
  Plus,
  Search,
  Pencil,
  Trash2,
  Power,
  Loader2,
  Contact,
  Star,
  ShieldAlert,
  Database,
} from "lucide-react";
import { toast } from "sonner";

import { can } from "@/lib/permissions";
import { formatRupiah } from "@/lib/contribution-template";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

type TabKey = "brands" | "staff" | "packages" | "lead-sources" | "team-roles";
type ActiveFilter = "all" | "true" | "false";

interface BrandItem {
  id: string;
  name: string;
  logoUrl: string | null;
  industry: string | null;
  notes: string | null;
  isActive: boolean;
  referenceCount: number;
  contactCount: number;
}

interface BrandContactItem {
  id: string;
  brandId: string;
  name: string;
  position: string | null;
  phone: string | null;
  email: string | null;
  isPrimary: boolean;
  isActive: boolean;
  referenceCount: number;
}

interface StaffItem {
  id: string;
  name: string;
  nickname: string | null;
  email: string | null;
  phone: string | null;
  type: "INTERNAL" | "EXTERNAL";
  isActive: boolean;
  userId: string | null;
  user: { id: string; email: string; role: Role } | null;
  referenceCount: number;
}

interface PackageItem {
  id: string;
  name: string;
  basePrice: number | null;
  defaultDeliverables: string | null;
  defaultViewsGuarantee: number | null;
  description: string | null;
  isActive: boolean;
  referenceCount: number;
}

interface SimpleMasterItem {
  id: string;
  name: string;
  description: string | null;
  isActive: boolean;
  referenceCount: number;
}

type AnyMasterItem = BrandItem | StaffItem | PackageItem | SimpleMasterItem;

const TABS: Array<{
  key: TabKey;
  label: string;
  singular: string;
  description: string;
  icon: React.ElementType;
}> = [
  {
    key: "brands",
    label: "Brands",
    singular: "Brand",
    description: "Master brand klien beserta daftar kontak PIC masing-masing.",
    icon: Building2,
  },
  {
    key: "staff",
    label: "Staff",
    singular: "Staf",
    description: "Staf internal (terhubung ke akun User) dan kontributor eksternal.",
    icon: Users,
  },
  {
    key: "packages",
    label: "Packages",
    singular: "Paket",
    description: "Paket campaign & brief beserta harga dasar dan deliverables bawaan.",
    icon: PackageIcon,
  },
  {
    key: "lead-sources",
    label: "Lead Sources",
    singular: "Sumber Lead",
    description: "Kanal asal inquiry brand (TikTok DM, Instagram DM, Email, dll.).",
    icon: Share2,
  },
  {
    key: "team-roles",
    label: "Team Roles",
    singular: "Peran Tim",
    description: "Peran kerja produksi konten (Creator, Editor, Talent, Scriptwriter, PM).",
    icon: Briefcase,
  },
];

export function MasterDataClient({ role }: { role: Role }) {
  const canWrite = can(role, "master:write");
  const canDelete = can(role, "master:delete");

  const [activeTab, setActiveTab] = useState<TabKey>("brands");
  const [search, setSearch] = useState("");
  const [activeFilter, setActiveFilter] = useState<ActiveFilter>("all");
  const [items, setItems] = useState<AnyMasterItem[]>([]);
  const [loading, setLoading] = useState(true);

  // Add / Edit modal state
  const [formOpen, setFormOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<AnyMasterItem | null>(null);
  const [saving, setSaving] = useState(false);
  const [formValues, setFormValues] = useState<Record<string, string | boolean>>({});

  // Delete / Soft-delete confirmation state
  const [deleteTarget, setDeleteTarget] = useState<AnyMasterItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Brand Contacts modal state
  const [contactsBrand, setContactsBrand] = useState<BrandItem | null>(null);
  const [contacts, setContacts] = useState<BrandContactItem[]>([]);
  const [contactsLoading, setContactsLoading] = useState(false);
  const [editingContact, setEditingContact] = useState<BrandContactItem | null>(null);
  const [contactForm, setContactForm] = useState({
    name: "",
    position: "",
    phone: "",
    email: "",
    isPrimary: false,
  });
  const [contactSaving, setContactSaving] = useState(false);

  const currentTabMeta = TABS.find((t) => t.key === activeTab)!;

  const fetchItems = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set("q", search.trim());
      if (activeFilter !== "all") params.set("active", activeFilter);
      const qs = params.toString();
      const res = await fetch(`/api/master/${activeTab}${qs ? `?${qs}` : ""}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Gagal memuat master data");
      setItems(Array.isArray(data.items) ? data.items : []);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal memuat data");
      setItems([]);
    } finally {
      setLoading(false);
    }
  }, [activeTab, search, activeFilter]);

  useEffect(() => {
    const timer = window.setTimeout(() => void fetchItems(), 150);
    return () => window.clearTimeout(timer);
  }, [fetchItems]);

  const fetchBrandContacts = useCallback(async (brandId: string) => {
    setContactsLoading(true);
    try {
      const res = await fetch(`/api/master/brands/${brandId}/contacts`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Gagal memuat kontak brand");
      setContacts(Array.isArray(data.items) ? data.items : []);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal memuat kontak");
      setContacts([]);
    } finally {
      setContactsLoading(false);
    }
  }, []);

  function openCreateModal() {
    setEditingItem(null);
    if (activeTab === "brands") {
      setFormValues({ name: "", logoUrl: "", industry: "", notes: "" });
    } else if (activeTab === "staff") {
      setFormValues({ name: "", nickname: "", email: "", phone: "", type: "EXTERNAL" });
    } else if (activeTab === "packages") {
      setFormValues({
        name: "",
        basePrice: "",
        defaultViewsGuarantee: "",
        defaultDeliverables: "",
        description: "",
      });
    } else {
      setFormValues({ name: "", description: "" });
    }
    setFormOpen(true);
  }

  function openEditModal(item: AnyMasterItem) {
    setEditingItem(item);
    if (activeTab === "brands") {
      const b = item as BrandItem;
      setFormValues({
        name: b.name,
        logoUrl: b.logoUrl ?? "",
        industry: b.industry ?? "",
        notes: b.notes ?? "",
        isActive: b.isActive,
      });
    } else if (activeTab === "staff") {
      const s = item as StaffItem;
      setFormValues({
        name: s.name,
        nickname: s.nickname ?? "",
        email: s.email ?? "",
        phone: s.phone ?? "",
        type: s.type,
        isActive: s.isActive,
      });
    } else if (activeTab === "packages") {
      const p = item as PackageItem;
      setFormValues({
        name: p.name,
        basePrice: p.basePrice !== null && p.basePrice !== undefined ? String(p.basePrice) : "",
        defaultViewsGuarantee:
          p.defaultViewsGuarantee !== null && p.defaultViewsGuarantee !== undefined
            ? String(p.defaultViewsGuarantee)
            : "",
        defaultDeliverables: p.defaultDeliverables ?? "",
        description: p.description ?? "",
        isActive: p.isActive,
      });
    } else {
      const s = item as SimpleMasterItem;
      setFormValues({
        name: s.name,
        description: s.description ?? "",
        isActive: s.isActive,
      });
    }
    setFormOpen(true);
  }

  async function handleSaveForm(e: React.FormEvent) {
    e.preventDefault();
    if (!canWrite) return;

    const payload: Record<string, unknown> = {
      name: String(formValues.name ?? "").trim(),
    };

    if (activeTab === "brands") {
      payload.logoUrl = String(formValues.logoUrl ?? "").trim() || null;
      payload.industry = String(formValues.industry ?? "").trim() || null;
      payload.notes = String(formValues.notes ?? "").trim() || null;
    } else if (activeTab === "staff") {
      payload.nickname = String(formValues.nickname ?? "").trim() || null;
      payload.email = String(formValues.email ?? "").trim() || null;
      payload.phone = String(formValues.phone ?? "").trim() || null;
      payload.type = formValues.type === "INTERNAL" ? "INTERNAL" : "EXTERNAL";
    } else if (activeTab === "packages") {
      const rawPrice = String(formValues.basePrice ?? "").trim();
      const rawViews = String(formValues.defaultViewsGuarantee ?? "").trim();
      payload.basePrice = rawPrice ? parseInt(rawPrice, 10) : null;
      payload.defaultViewsGuarantee = rawViews ? parseInt(rawViews, 10) : null;
      payload.defaultDeliverables = String(formValues.defaultDeliverables ?? "").trim() || null;
      payload.description = String(formValues.description ?? "").trim() || null;
    } else {
      payload.description = String(formValues.description ?? "").trim() || null;
    }

    if (editingItem && typeof formValues.isActive === "boolean") {
      payload.isActive = formValues.isActive;
    }

    setSaving(true);
    try {
      const url = editingItem
        ? `/api/master/${activeTab}/${editingItem.id}`
        : `/api/master/${activeTab}`;
      const res = await fetch(url, {
        method: editingItem ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Gagal menyimpan data");

      toast.success(
        editingItem
          ? `${currentTabMeta.singular} diperbarui`
          : `${currentTabMeta.singular} berhasil ditambahkan`
      );
      setFormOpen(false);
      await fetchItems();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal menyimpan data");
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleActive(item: AnyMasterItem) {
    if (!canWrite) return;
    try {
      const res = await fetch(`/api/master/${activeTab}/${item.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isActive: !item.isActive }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Gagal mengubah status");

      toast.success(
        item.isActive
          ? `"${item.name}" dinonaktifkan`
          : `"${item.name}" diaktifkan kembali`
      );
      await fetchItems();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal mengubah status");
    }
  }

  async function confirmDelete() {
    if (!deleteTarget || !canDelete || deleting) return;
    setDeleting(true);
    try {
      const res = await fetch(`/api/master/${activeTab}/${deleteTarget.id}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Gagal menghapus data");

      toast.success(data.message || "Data diproses");
      setDeleteTarget(null);
      await fetchItems();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal menghapus data");
    } finally {
      setDeleting(false);
    }
  }

  function openContactsDialog(brand: BrandItem) {
    setContactsBrand(brand);
    setEditingContact(null);
    setContactForm({ name: "", position: "", phone: "", email: "", isPrimary: false });
    void fetchBrandContacts(brand.id);
  }

  function startEditContact(c: BrandContactItem) {
    setEditingContact(c);
    setContactForm({
      name: c.name,
      position: c.position ?? "",
      phone: c.phone ?? "",
      email: c.email ?? "",
      isPrimary: c.isPrimary,
    });
  }

  async function handleSaveContact(e: React.FormEvent) {
    e.preventDefault();
    if (!contactsBrand || !canWrite) return;
    if (!contactForm.name.trim()) {
      toast.error("Nama kontak wajib diisi");
      return;
    }

    setContactSaving(true);
    try {
      const url = editingContact
        ? `/api/master/brands/${contactsBrand.id}/contacts/${editingContact.id}`
        : `/api/master/brands/${contactsBrand.id}/contacts`;
      const res = await fetch(url, {
        method: editingContact ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: contactForm.name.trim(),
          position: contactForm.position.trim() || null,
          phone: contactForm.phone.trim() || null,
          email: contactForm.email.trim() || null,
          isPrimary: contactForm.isPrimary,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Gagal menyimpan kontak");

      toast.success(editingContact ? "Kontak diperbarui" : "Kontak ditambahkan");
      setEditingContact(null);
      setContactForm({ name: "", position: "", phone: "", email: "", isPrimary: false });
      await fetchBrandContacts(contactsBrand.id);
      await fetchItems();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal menyimpan kontak");
    } finally {
      setContactSaving(false);
    }
  }

  async function handleDeleteContact(contact: BrandContactItem) {
    if (!contactsBrand || !canDelete) return;
    try {
      const res = await fetch(
        `/api/master/brands/${contactsBrand.id}/contacts/${contact.id}`,
        { method: "DELETE" }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Gagal menghapus kontak");
      toast.success(data.message || "Kontak dihapus");
      await fetchBrandContacts(contactsBrand.id);
      await fetchItems();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal menghapus kontak");
    }
  }

  async function handleReactivateContact(contact: BrandContactItem) {
    if (!contactsBrand || !canWrite) return;
    try {
      const res = await fetch(
        `/api/master/brands/${contactsBrand.id}/contacts/${contact.id}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ isActive: !contact.isActive }),
        }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Gagal mengubah status kontak");
      toast.success(contact.isActive ? "Kontak dinonaktifkan" : "Kontak diaktifkan kembali");
      await fetchBrandContacts(contactsBrand.id);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal mengubah status kontak");
    }
  }

  return (
    <div className="container mx-auto py-8 px-6 max-w-6xl space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold flex items-center gap-2.5">
            <Database className="h-7 w-7 text-primary" />
            Master Data
          </h1>
          <p className="text-muted-foreground mt-1 text-sm">
            Kelola data referensi brand, staf, paket, sumber lead, dan peran tim secara terpusat.
          </p>
        </div>

        {!canWrite && (
          <Badge variant="outline" className="gap-1.5 py-1.5 px-3 text-xs">
            <ShieldAlert className="h-3.5 w-3.5 text-amber-600" />
            Mode Read-Only ({role})
          </Badge>
        )}
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 border-b pb-3">
        {TABS.map((tab) => {
          const Icon = tab.icon;
          const active = tab.key === activeTab;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => {
                if (tab.key === activeTab) return;
                setItems([]);
                setLoading(true);
                setActiveTab(tab.key);
                setSearch("");
              }}
              className={
                "inline-flex items-center gap-2 rounded-md px-3.5 py-2 text-sm font-medium transition " +
                (active
                  ? "bg-primary text-primary-foreground shadow-xs"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground")
              }
            >
              <Icon className="h-4 w-4" />
              {tab.label}
            </button>
          );
        })}
      </div>

      <Card>
        <CardHeader className="pb-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <CardTitle className="text-lg">{currentTabMeta.label}</CardTitle>
              <CardDescription>{currentTabMeta.description}</CardDescription>
            </div>
            {canWrite && (
              <Button onClick={openCreateModal} className="gap-1.5">
                <Plus className="h-4 w-4" />
                Tambah {currentTabMeta.singular}
              </Button>
            )}
          </div>

          <div className="mt-4 flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-[220px] max-w-sm">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={`Cari ${currentTabMeta.label.toLowerCase()}...`}
                className="pl-9"
              />
            </div>

            <div className="inline-flex rounded-md border p-0.5 bg-muted/40 text-xs">
              {(
                [
                  { value: "all", label: "Semua" },
                  { value: "true", label: "Aktif" },
                  { value: "false", label: "Nonaktif" },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setActiveFilter(opt.value)}
                  className={
                    "rounded px-2.5 py-1.5 font-medium transition " +
                    (activeFilter === opt.value
                      ? "bg-background text-foreground shadow-xs"
                      : "text-muted-foreground hover:text-foreground")
                  }
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </CardHeader>

        <CardContent>
          {loading ? (
            <div className="flex items-center justify-center py-12 text-muted-foreground gap-2 text-sm">
              <Loader2 className="h-4 w-4 animate-spin" />
              Memuat {currentTabMeta.label.toLowerCase()}...
            </div>
          ) : items.length === 0 ? (
            <div className="py-12 text-center text-sm text-muted-foreground">
              Belum ada data {currentTabMeta.label.toLowerCase()} yang cocok.
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Nama</TableHead>
                  {activeTab === "brands" && <TableHead>Industri / Kontak</TableHead>}
                  {activeTab === "staff" && <TableHead>Tipe & Info</TableHead>}
                  {activeTab === "packages" && <TableHead>Harga & Default</TableHead>}
                  {(activeTab === "lead-sources" || activeTab === "team-roles") && (
                    <TableHead>Deskripsi</TableHead>
                  )}
                  <TableHead className="text-center">Referensi</TableHead>
                  <TableHead className="text-center">Status</TableHead>
                  {(canWrite || canDelete) && <TableHead className="text-right">Aksi</TableHead>}
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((item) => (
                  <TableRow key={item.id} className={!item.isActive ? "opacity-60" : undefined}>
                    <TableCell className="font-medium">
                      <div className="flex items-center gap-2.5">
                        {activeTab === "brands" && (item as BrandItem).logoUrl && (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={(item as BrandItem).logoUrl!}
                            alt={item.name}
                            className="h-7 w-7 rounded object-cover border bg-muted shrink-0"
                          />
                        )}
                        <div>
                          <div>{item.name}</div>
                          {activeTab === "staff" && (item as StaffItem).nickname && (
                            <div className="text-xs text-muted-foreground">
                              Alias: {(item as StaffItem).nickname}
                            </div>
                          )}
                        </div>
                      </div>
                    </TableCell>

                    {activeTab === "brands" && (
                      <TableCell>
                        <div className="flex flex-wrap items-center gap-2">
                          {(item as BrandItem).industry && (
                            <span className="text-xs text-muted-foreground">
                              {(item as BrandItem).industry}
                            </span>
                          )}
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-7 text-xs gap-1"
                            onClick={() => openContactsDialog(item as BrandItem)}
                          >
                            <Contact className="h-3.5 w-3.5" />
                            Kontak ({(item as BrandItem).contactCount})
                          </Button>
                        </div>
                      </TableCell>
                    )}

                    {activeTab === "staff" && (
                      <TableCell>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge
                            variant={
                              (item as StaffItem).type === "INTERNAL" ? "default" : "secondary"
                            }
                            className="text-[10px]"
                          >
                            {(item as StaffItem).type}
                          </Badge>
                          {(item as StaffItem).user && (
                            <Badge variant="outline" className="text-[10px]">
                              User: {(item as StaffItem).user!.role}
                            </Badge>
                          )}
                          {(item as StaffItem).email && (
                            <span className="text-xs text-muted-foreground">
                              {(item as StaffItem).email}
                            </span>
                          )}
                        </div>
                      </TableCell>
                    )}

                    {activeTab === "packages" && (
                      <TableCell>
                        <div className="text-xs space-y-0.5">
                          <div className="font-medium">
                            {typeof (item as PackageItem).basePrice === "number"
                              ? formatRupiah((item as PackageItem).basePrice!)
                              : "Harga fleksibel"}
                          </div>
                          {typeof (item as PackageItem).defaultViewsGuarantee === "number" && (
                            <div className="text-muted-foreground">
                              Guarantee:{" "}
                              {(item as PackageItem).defaultViewsGuarantee!.toLocaleString("id-ID")}{" "}
                              views
                            </div>
                          )}
                          {(item as PackageItem).defaultDeliverables && (
                            <div className="text-muted-foreground truncate max-w-xs">
                              {(item as PackageItem).defaultDeliverables}
                            </div>
                          )}
                        </div>
                      </TableCell>
                    )}

                    {(activeTab === "lead-sources" || activeTab === "team-roles") && (
                      <TableCell className="text-xs text-muted-foreground max-w-sm truncate">
                        {(item as SimpleMasterItem).description || "—"}
                      </TableCell>
                    )}

                    <TableCell className="text-center">
                      <Badge variant="outline" className="text-xs font-mono">
                        {item.referenceCount}
                      </Badge>
                    </TableCell>

                    <TableCell className="text-center">
                      <Badge
                        variant={item.isActive ? "default" : "secondary"}
                        className={
                          item.isActive
                            ? "bg-emerald-600 hover:bg-emerald-600 text-white text-[11px]"
                            : "text-[11px]"
                        }
                      >
                        {item.isActive ? "Aktif" : "Nonaktif"}
                      </Badge>
                    </TableCell>

                    {(canWrite || canDelete) && (
                      <TableCell className="text-right">
                        <div className="inline-flex items-center gap-1">
                          {canWrite && (
                            <>
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                title="Edit"
                                onClick={() => openEditModal(item)}
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </Button>
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                title={item.isActive ? "Nonaktifkan" : "Aktifkan"}
                                onClick={() => void handleToggleActive(item)}
                              >
                                <Power
                                  className={
                                    "h-3.5 w-3.5 " +
                                    (item.isActive ? "text-amber-600" : "text-emerald-600")
                                  }
                                />
                              </Button>
                            </>
                          )}
                          {canDelete && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              title={
                                item.referenceCount > 0 ? "Nonaktifkan (dipakai)" : "Hapus permanen"
                              }
                              onClick={() => setDeleteTarget(item)}
                            >
                              <Trash2 className="h-3.5 w-3.5 text-destructive" />
                            </Button>
                          )}
                        </div>
                      </TableCell>
                    )}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* Add / Edit Master Item Dialog */}
      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent className="sm:max-w-[500px]">
          <form onSubmit={handleSaveForm}>
            <DialogHeader>
              <DialogTitle>
                {editingItem ? `Edit ${currentTabMeta.singular}` : `Tambah ${currentTabMeta.singular}`}
              </DialogTitle>
              <DialogDescription>
                Nama unik secara case-insensitive (duplikat otomatis ditolak).
              </DialogDescription>
            </DialogHeader>

            <div className="grid gap-4 py-4">
              <div className="grid gap-1.5">
                <Label htmlFor="master-name">Nama *</Label>
                <Input
                  id="master-name"
                  value={String(formValues.name ?? "")}
                  onChange={(e) => setFormValues((f) => ({ ...f, name: e.target.value }))}
                  required
                />
              </div>

              {activeTab === "brands" && (
                <>
                  <div className="grid gap-1.5">
                    <Label htmlFor="brand-industry">Industri</Label>
                    <Input
                      id="brand-industry"
                      value={String(formValues.industry ?? "")}
                      onChange={(e) => setFormValues((f) => ({ ...f, industry: e.target.value }))}
                      placeholder="F&B, Skincare, Education, Esports..."
                    />
                  </div>
                  <div className="grid gap-1.5">
                    <Label htmlFor="brand-logo">Logo URL</Label>
                    <Input
                      id="brand-logo"
                      value={String(formValues.logoUrl ?? "")}
                      onChange={(e) => setFormValues((f) => ({ ...f, logoUrl: e.target.value }))}
                      placeholder="https://example.com/logo.png"
                    />
                  </div>
                  <div className="grid gap-1.5">
                    <Label htmlFor="brand-notes">Catatan</Label>
                    <textarea
                      id="brand-notes"
                      rows={3}
                      value={String(formValues.notes ?? "")}
                      onChange={(e) => setFormValues((f) => ({ ...f, notes: e.target.value }))}
                      className="rounded-md border bg-background px-3 py-2 text-sm resize-y"
                    />
                  </div>
                </>
              )}

              {activeTab === "staff" && (
                <>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="grid gap-1.5">
                      <Label htmlFor="staff-type">Tipe</Label>
                      <select
                        id="staff-type"
                        value={String(formValues.type ?? "EXTERNAL")}
                        onChange={(e) => setFormValues((f) => ({ ...f, type: e.target.value }))}
                        className="rounded-md border bg-background px-3 py-2 text-sm"
                      >
                        <option value="INTERNAL">INTERNAL</option>
                        <option value="EXTERNAL">EXTERNAL</option>
                      </select>
                    </div>
                    <div className="grid gap-1.5">
                      <Label htmlFor="staff-nickname">Nama Panggilan</Label>
                      <Input
                        id="staff-nickname"
                        value={String(formValues.nickname ?? "")}
                        onChange={(e) =>
                          setFormValues((f) => ({ ...f, nickname: e.target.value }))
                        }
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="grid gap-1.5">
                      <Label htmlFor="staff-email">Email</Label>
                      <Input
                        id="staff-email"
                        type="email"
                        value={String(formValues.email ?? "")}
                        onChange={(e) => setFormValues((f) => ({ ...f, email: e.target.value }))}
                      />
                    </div>
                    <div className="grid gap-1.5">
                      <Label htmlFor="staff-phone">No. HP / WhatsApp</Label>
                      <Input
                        id="staff-phone"
                        value={String(formValues.phone ?? "")}
                        onChange={(e) => setFormValues((f) => ({ ...f, phone: e.target.value }))}
                      />
                    </div>
                  </div>
                </>
              )}

              {activeTab === "packages" && (
                <>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="grid gap-1.5">
                      <Label htmlFor="pkg-price">Harga Dasar (Rp)</Label>
                      <Input
                        id="pkg-price"
                        type="number"
                        min="0"
                        value={String(formValues.basePrice ?? "")}
                        onChange={(e) =>
                          setFormValues((f) => ({ ...f, basePrice: e.target.value }))
                        }
                        placeholder="500000"
                      />
                    </div>
                    <div className="grid gap-1.5">
                      <Label htmlFor="pkg-views">Default Views Guarantee</Label>
                      <Input
                        id="pkg-views"
                        type="number"
                        min="0"
                        value={String(formValues.defaultViewsGuarantee ?? "")}
                        onChange={(e) =>
                          setFormValues((f) => ({
                            ...f,
                            defaultViewsGuarantee: e.target.value,
                          }))
                        }
                        placeholder="20000"
                      />
                    </div>
                  </div>
                  <div className="grid gap-1.5">
                    <Label htmlFor="pkg-deliverables">Default Deliverables</Label>
                    <textarea
                      id="pkg-deliverables"
                      rows={2}
                      value={String(formValues.defaultDeliverables ?? "")}
                      onChange={(e) =>
                        setFormValues((f) => ({ ...f, defaultDeliverables: e.target.value }))
                      }
                      placeholder="1 TikTok video, 1 IG Story..."
                      className="rounded-md border bg-background px-3 py-2 text-sm resize-y"
                    />
                  </div>
                  <div className="grid gap-1.5">
                    <Label htmlFor="pkg-desc">Deskripsi</Label>
                    <textarea
                      id="pkg-desc"
                      rows={2}
                      value={String(formValues.description ?? "")}
                      onChange={(e) =>
                        setFormValues((f) => ({ ...f, description: e.target.value }))
                      }
                      className="rounded-md border bg-background px-3 py-2 text-sm resize-y"
                    />
                  </div>
                </>
              )}

              {(activeTab === "lead-sources" || activeTab === "team-roles") && (
                <div className="grid gap-1.5">
                  <Label htmlFor="simple-desc">Deskripsi</Label>
                  <textarea
                    id="simple-desc"
                    rows={3}
                    value={String(formValues.description ?? "")}
                    onChange={(e) =>
                      setFormValues((f) => ({ ...f, description: e.target.value }))
                    }
                    className="rounded-md border bg-background px-3 py-2 text-sm resize-y"
                  />
                </div>
              )}
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setFormOpen(false)}
                disabled={saving}
              >
                Batal
              </Button>
              <Button type="submit" disabled={saving}>
                {saving ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />
                    Menyimpan...
                  </>
                ) : (
                  "Simpan"
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Brand Contacts Dialog */}
      <Dialog
        open={!!contactsBrand}
        onOpenChange={(o) => !o && setContactsBrand(null)}
      >
        <DialogContent className="sm:max-w-[640px]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Contact className="h-5 w-5 text-primary" />
              Kontak Brand — {contactsBrand?.name}
            </DialogTitle>
            <DialogDescription>
              Daftar PIC dari brand ini untuk dipilih saat mencatat Brief baru.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 max-h-[65vh] overflow-y-auto pr-1">
            {contactsLoading ? (
              <div className="flex items-center justify-center py-6 text-sm text-muted-foreground gap-2">
                <Loader2 className="h-4 w-4 animate-spin" />
                Memuat kontak...
              </div>
            ) : contacts.length === 0 ? (
              <p className="text-sm text-muted-foreground text-center py-4">
                Belum ada kontak untuk brand ini.
              </p>
            ) : (
              <div className="space-y-2">
                {contacts.map((c) => (
                  <div
                    key={c.id}
                    className={
                      "flex items-center justify-between gap-3 rounded-md border p-3 text-sm " +
                      (!c.isActive ? "opacity-60 bg-muted/30" : "")
                    }
                  >
                    <div className="min-w-0">
                      <div className="font-medium flex items-center gap-1.5 flex-wrap">
                        <span>{c.name}</span>
                        {c.isPrimary && (
                          <Badge className="text-[10px] gap-0.5 py-0">
                            <Star className="h-2.5 w-2.5" /> Primary
                          </Badge>
                        )}
                        {!c.isActive && (
                          <Badge variant="secondary" className="text-[10px] py-0">
                            Nonaktif
                          </Badge>
                        )}
                      </div>
                      <div className="text-xs text-muted-foreground mt-0.5">
                        {[c.position, c.phone, c.email].filter(Boolean).join(" · ") || "—"}
                      </div>
                    </div>
                    {(canWrite || canDelete) && (
                      <div className="flex items-center gap-1 shrink-0">
                        {canWrite && (
                          <>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={() => startEditContact(c)}
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={() => void handleReactivateContact(c)}
                            >
                              <Power
                                className={
                                  "h-3.5 w-3.5 " +
                                  (c.isActive ? "text-amber-600" : "text-emerald-600")
                                }
                              />
                            </Button>
                          </>
                        )}
                        {canDelete && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => void handleDeleteContact(c)}
                          >
                            <Trash2 className="h-3.5 w-3.5 text-destructive" />
                          </Button>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            {canWrite && (
              <form
                onSubmit={handleSaveContact}
                className="rounded-md border bg-muted/30 p-4 space-y-3"
              >
                <div className="text-sm font-semibold">
                  {editingContact ? `Edit Kontak: ${editingContact.name}` : "Tambah Kontak Baru"}
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="grid gap-1">
                    <Label htmlFor="contact-name" className="text-xs">
                      Nama PIC *
                    </Label>
                    <Input
                      id="contact-name"
                      value={contactForm.name}
                      onChange={(e) =>
                        setContactForm((f) => ({ ...f, name: e.target.value }))
                      }
                      placeholder="Budi Santoso"
                      required
                    />
                  </div>
                  <div className="grid gap-1">
                    <Label htmlFor="contact-pos" className="text-xs">
                      Jabatan
                    </Label>
                    <Input
                      id="contact-pos"
                      value={contactForm.position}
                      onChange={(e) =>
                        setContactForm((f) => ({ ...f, position: e.target.value }))
                      }
                      placeholder="Brand Manager"
                    />
                  </div>
                  <div className="grid gap-1">
                    <Label htmlFor="contact-phone" className="text-xs">
                      No. Telepon / WA
                    </Label>
                    <Input
                      id="contact-phone"
                      value={contactForm.phone}
                      onChange={(e) =>
                        setContactForm((f) => ({ ...f, phone: e.target.value }))
                      }
                      placeholder="0812..."
                    />
                  </div>
                  <div className="grid gap-1">
                    <Label htmlFor="contact-email" className="text-xs">
                      Email
                    </Label>
                    <Input
                      id="contact-email"
                      type="email"
                      value={contactForm.email}
                      onChange={(e) =>
                        setContactForm((f) => ({ ...f, email: e.target.value }))
                      }
                      placeholder="budi@brand.com"
                    />
                  </div>
                </div>
                <label className="flex items-center gap-2 text-xs cursor-pointer">
                  <input
                    type="checkbox"
                    checked={contactForm.isPrimary}
                    onChange={(e) =>
                      setContactForm((f) => ({ ...f, isPrimary: e.target.checked }))
                    }
                  />
                  Jadikan kontak utama (Primary)
                </label>
                <div className="flex justify-end gap-2">
                  {editingContact && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        setEditingContact(null);
                        setContactForm({
                          name: "",
                          position: "",
                          phone: "",
                          email: "",
                          isPrimary: false,
                        });
                      }}
                    >
                      Batal Edit
                    </Button>
                  )}
                  <Button type="submit" size="sm" disabled={contactSaving}>
                    {contactSaving ? "Menyimpan..." : editingContact ? "Update Kontak" : "Tambah Kontak"}
                  </Button>
                </div>
              </form>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* Delete / Soft-Delete Confirmation */}
      {(() => {
        const isLinkedUserStaff =
          activeTab === "staff" &&
          deleteTarget !== null &&
          Boolean((deleteTarget as StaffItem).userId);
        const willSoftDelete =
          deleteTarget !== null && (deleteTarget.referenceCount > 0 || isLinkedUserStaff);

        return (
          <AlertDialog
            open={!!deleteTarget}
            onOpenChange={(o) => !o && !deleting && setDeleteTarget(null)}
          >
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>
                  {willSoftDelete
                    ? `Nonaktifkan ${currentTabMeta.singular}?`
                    : `Hapus ${currentTabMeta.singular}?`}
                </AlertDialogTitle>
                <AlertDialogDescription>
                  {isLinkedUserStaff && deleteTarget?.referenceCount === 0 ? (
                    <>
                      <strong>{deleteTarget.name}</strong> terhubung dengan akun User sistem,
                      sehingga tidak akan dihapus permanen melainkan{" "}
                      <strong>dinonaktifkan (soft delete)</strong>.
                    </>
                  ) : willSoftDelete && deleteTarget ? (
                    <>
                      <strong>{deleteTarget.name}</strong> sedang direferensikan oleh{" "}
                      <strong>{deleteTarget.referenceCount}</strong> data lain
                      {isLinkedUserStaff ? " dan terhubung dengan akun User" : ""}, sehingga tidak
                      akan dihapus permanen melainkan <strong>dinonaktifkan (soft delete)</strong>{" "}
                      agar data historis tetap utuh.
                    </>
                  ) : (
                    <>
                      <strong>{deleteTarget?.name}</strong> belum direferensikan oleh data mana pun
                      dan akan dihapus permanen.
                    </>
                  )}
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel disabled={deleting}>Batal</AlertDialogCancel>
                <AlertDialogAction
                  onClick={(e) => {
                    e.preventDefault();
                    void confirmDelete();
                  }}
                  disabled={deleting}
                  className="bg-destructive hover:bg-destructive/90"
                >
                  {deleting ? "Memproses..." : willSoftDelete ? "Nonaktifkan" : "Hapus Permanen"}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        );
      })()}
    </div>
  );
}
