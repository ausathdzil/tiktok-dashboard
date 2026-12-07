"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { ArrowLeft, Save } from "lucide-react";

import { can } from "@/lib/permissions";
import {
  MasterCombobox,
  MasterMultiCombobox,
} from "@/components/master/master-combobox";

export default function NewBriefPage() {
  const router = useRouter();
  const { data: session } = useSession();
  const role = session?.user?.role;
  const canCreateMaster = can(role, "master:write");
  const today = new Date().toISOString().split("T")[0] ?? "";

  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    brandId: null as string | null,
    brandName: "",
    brandContactId: null as string | null,
    brandContactLabel: "",
    inquiryDate: today,
    leadSourceId: null as string | null,
    leadSourceLabel: "",
    staffIds: [] as string[],
    staffItems: [] as Array<{ id: string; name: string }>,
    internalNotes: "",
  });

  useEffect(() => {
    if (role === "VIEWER") {
      router.replace("/dashboard/briefs");
    }
  }, [role, router]);

  if (role === "VIEWER") {
    return null;
  }

  async function handleSubmit() {
    if (!form.brandId) {
      toast.error("Brand wajib dipilih dari Master Data");
      return;
    }
    if (!form.inquiryDate) {
      toast.error("Inquiry date wajib diisi");
      return;
    }

    setSaving(true);
    try {
      const res = await fetch("/api/briefs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          brandId: form.brandId,
          brandContactId: form.brandContactId,
          inquiryDate: form.inquiryDate,
          leadSourceId: form.leadSourceId,
          status: "INQUIRY",
          staffIds: form.staffIds,
          internalNotes: form.internalNotes.trim() || null,
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to create");

      toast.success("Brief created");
      router.push("/dashboard/briefs/" + data.brief.id);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to create");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="container mx-auto py-8 max-w-2xl">
      <div className="mb-6">
        <Link
          href="/dashboard/briefs"
          className="inline-flex items-center text-sm text-muted-foreground hover:text-foreground mb-4"
        >
          <ArrowLeft className="mr-1 h-4 w-4" />
          Back to briefs
        </Link>
        <h1 className="text-3xl font-bold">New Brief</h1>
        <p className="text-muted-foreground mt-2">
          Catat brand inquiry baru. Detail campaign bisa diisi setelah negosiasi.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Inquiry Details</CardTitle>
          <CardDescription>Pilih data brand, kontak PIC, sumber lead, dan staf PIC dari Master Data</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div>
            <label className="text-sm font-medium">Brand *</label>
            <MasterCombobox
              endpoint="/api/master/brands"
              value={form.brandId}
              selectedLabel={form.brandName}
              onChange={(id, item) =>
                setForm((f) => ({
                  ...f,
                  brandId: id,
                  brandName: item?.name ?? "",
                  // Reset kontak jika brand berganti
                  brandContactId: id !== f.brandId ? null : f.brandContactId,
                  brandContactLabel: id !== f.brandId ? "" : f.brandContactLabel,
                }))
              }
              placeholder="— Pilih brand —"
              searchPlaceholder="Cari atau tambah brand..."
              allowCreate={canCreateMaster}
              createLabel="Tambah brand baru"
              renderMeta={(it) => it.industry ?? null}
              clearable={false}
              className="mt-1"
            />
          </div>

          <div>
            <label className="text-sm font-medium">Brand Contact (PIC Brand)</label>
            <MasterCombobox
              endpoint={form.brandId ? `/api/master/brands/${form.brandId}/contacts` : null}
              value={form.brandContactId}
              selectedLabel={form.brandContactLabel}
              onChange={(id, item) =>
                setForm((f) => ({
                  ...f,
                  brandContactId: id,
                  brandContactLabel: item?.name ?? "",
                }))
              }
              placeholder={
                form.brandId
                  ? "— Pilih kontak PIC brand (opsional) —"
                  : "Pilih brand terlebih dahulu"
              }
              searchPlaceholder="Cari atau tambah kontak..."
              emptyText="Belum ada kontak untuk brand ini"
              allowCreate={canCreateMaster && !!form.brandId}
              createLabel="Tambah kontak baru"
              renderMeta={(it) =>
                [it.position, it.phone, it.email].filter(Boolean).join(" · ") || null
              }
              disabled={!form.brandId}
              className="mt-1"
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="text-sm font-medium">Inquiry Date *</label>
              <input
                type="date"
                value={form.inquiryDate}
                onChange={(e) => setForm((f) => ({ ...f, inquiryDate: e.target.value }))}
                className="mt-1 block w-full rounded-md border bg-background px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="text-sm font-medium">Source</label>
              <MasterCombobox
                endpoint="/api/master/lead-sources"
                value={form.leadSourceId}
                selectedLabel={form.leadSourceLabel}
                onChange={(id, item) =>
                  setForm((f) => ({
                    ...f,
                    leadSourceId: id,
                    leadSourceLabel: item?.name ?? "",
                  }))
                }
                placeholder="— Pilih source —"
                searchPlaceholder="Cari sumber lead..."
                allowCreate={canCreateMaster}
                createLabel="Tambah sumber lead"
                className="mt-1"
              />
            </div>
          </div>

          <div>
            <label className="text-sm font-medium">Assigned To (Staf PIC)</label>
            <MasterMultiCombobox
              endpoint="/api/master/staff"
              values={form.staffIds}
              selectedItems={form.staffItems}
              onChange={(ids, items) =>
                setForm((f) => ({ ...f, staffIds: ids, staffItems: items }))
              }
              placeholder="Pilih satu atau lebih staf PIC (opsional)"
              searchPlaceholder="Cari atau tambah staf..."
              allowCreate={canCreateMaster}
              createLabel="Tambah staf baru"
              renderMeta={(it) => it.email ?? it.nickname ?? null}
              className="mt-1"
            />
          </div>

          <div>
            <label className="text-sm font-medium">Internal Notes</label>
            <textarea
              value={form.internalNotes}
              onChange={(e) => setForm((f) => ({ ...f, internalNotes: e.target.value }))}
              placeholder="Catatan internal team (optional)"
              rows={3}
              className="mt-1 block w-full rounded-md border bg-background px-3 py-2 text-sm resize-y"
            />
          </div>

          <Button onClick={handleSubmit} disabled={saving} className="w-full" size="lg">
            <Save className="mr-2 h-4 w-4" />
            {saving ? "Creating..." : "Create Brief"}
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}