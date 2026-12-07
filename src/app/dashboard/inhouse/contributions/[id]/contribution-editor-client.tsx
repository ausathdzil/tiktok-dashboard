"use client";

import { useEffect, useState, useMemo, useCallback } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Save,
  Download,
  Plus,
  Trash2,
  Users,
  UserPlus,
  RotateCcw,
  Loader2,
  CheckCircle,
  AlertCircle,
  Sparkles,
  Receipt,
} from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { MasterCombobox } from "@/components/master/master-combobox";
import { usePermission } from "@/hooks/use-permission";
import {
  calculateContribution,
  formatRupiah,
  DEFAULT_CONTRIBUTION_TASKS,
  resolveDefaultTaskAssigneeMemberIds,
  type ProductionCostItem,
  type ProductionCostSplit,
} from "@/lib/contribution-template";

interface TeamRoleOption {
  id: string;
  name: string;
  isActive?: boolean;
}

interface PlanMember {
  id: string;
  staffId: string;
  name: string;
  userId?: string | null;
  teamRoleId: string | null;
  teamRoleName?: string | null;
  staffType?: "INTERNAL" | "EXTERNAL";
}

interface PlanTask {
  id?: string;
  orderNumber: number;
  title: string;
  weight: number;
  details?: string;
  isAllTeam: boolean;
  assigneeMemberIds: string[];
  notes?: string;
}

interface PlanData {
  id: string;
  title: string;
  brandId: string | null;
  brandName: string | null;
  totalAmount?: number;
  objective: string | null;
  planType: string | null;
  howTo: string | null;
  notes: string | null;
  date: string;
  status: string;
  members: PlanMember[];
  tasks: PlanTask[];
  productionCosts?: ProductionCostItem[];
}

const EXTERNAL_SPLIT_VALUE = "__external__";

function generateClientMemberId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `temp-member-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function ContributionEditorClient({ planId }: { planId: string }) {
  const canWrite = usePermission("contribution:write");
  const canCreateMaster = usePermission("master:write");
  const canReadSensitive = usePermission("contribution:readSensitive");
  const [teamRoles, setTeamRoles] = useState<TeamRoleOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);

  // Form states
  const [title, setTitle] = useState("");
  const [brandId, setBrandId] = useState<string | null>(null);
  const [brandName, setBrandName] = useState("");
  const [totalAmount, setTotalAmount] = useState<number>(0);
  const [objective, setObjective] = useState("");
  const [planType, setPlanType] = useState("");
  const [howTo, setHowTo] = useState("");
  const [notes, setNotes] = useState("");
  const [status, setStatus] = useState<string>("ACTIVE");
  const [members, setMembers] = useState<PlanMember[]>([]);
  const [tasks, setTasks] = useState<PlanTask[]>([]);
  const [productionCosts, setProductionCosts] = useState<ProductionCostItem[]>([]);

  // Dialog state: Add contributor from Master Staff + TeamRole
  const [addMemberOpen, setAddMemberOpen] = useState(false);
  const [selectedStaffId, setSelectedStaffId] = useState<string | null>(null);
  const [selectedStaffName, setSelectedStaffName] = useState("");
  const [selectedTeamRoleId, setSelectedTeamRoleId] = useState<string | null>(null);
  const [selectedTeamRoleName, setSelectedTeamRoleName] = useState("");

  const applyPlanState = useCallback((p: PlanData) => {
    setTitle(p.title || "");
    setBrandId(p.brandId ?? null);
    setBrandName(p.brandName || "");
    setTotalAmount(p.totalAmount ?? 0);
    setObjective(p.objective || "");
    setPlanType(p.planType || "");
    setHowTo(p.howTo || "");
    setNotes(p.notes || "");
    setStatus(p.status || "ACTIVE");
    setMembers(
      (p.members || []).map((m) => ({
        id: m.id,
        staffId: m.staffId,
        name: m.name,
        userId: m.userId ?? null,
        teamRoleId: m.teamRoleId ?? null,
        teamRoleName: m.teamRoleName ?? null,
        staffType: m.staffType,
      }))
    );
    setTasks(
      (p.tasks || []).map((t) => ({
        id: t.id,
        orderNumber: t.orderNumber,
        title: t.title,
        weight: t.weight,
        details: t.details ?? "",
        isAllTeam: Boolean(t.isAllTeam),
        assigneeMemberIds: Array.isArray(t.assigneeMemberIds)
          ? t.assigneeMemberIds
          : [],
        notes: t.notes ?? "",
      }))
    );
    setProductionCosts(
      (p.productionCosts || []).map((c) => ({
        id: c.id,
        notes: c.notes ?? "",
        totalAmount: c.totalAmount ?? 0,
        splits: (c.splits || []).map((s) => ({
          id: s.id,
          memberId: s.memberId ?? null,
          memberName: s.memberName,
          amount: s.amount ?? 0,
          notes: s.notes ?? "",
        })),
      }))
    );
  }, []);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [planRes, rolesRes] = await Promise.all([
        fetch(`/api/inhouse/contributions/${planId}`),
        fetch("/api/master/team-roles?active=true"),
      ]);

      const planJson = await planRes.json();
      if (!planRes.ok) throw new Error(planJson.error || "Gagal memuat plan");

      if (rolesRes.ok) {
        const rolesJson = await rolesRes.json();
        if (Array.isArray(rolesJson.items)) {
          setTeamRoles(rolesJson.items);
        }
      }

      applyPlanState(planJson.plan as PlanData);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal memuat data");
    } finally {
      setLoading(false);
    }
  }, [planId, applyPlanState]);

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (active) void loadData();
    });
    return () => {
      active = false;
    };
  }, [loadData]);

  // Real-time ID-based calculation whenever members, tasks, productionCosts, or totalAmount change
  const calculation = useMemo(() => {
    return calculateContribution(
      totalAmount,
      members.map((m) => ({
        id: m.id,
        staffId: m.staffId,
        name: m.name,
        userId: m.userId,
        teamRoleId: m.teamRoleId,
        teamRoleName: m.teamRoleName,
      })),
      tasks.map((t) => ({
        title: t.title,
        weight: t.weight,
        isAllTeam: t.isAllTeam,
        assigneeMemberIds: t.assigneeMemberIds,
      })),
      productionCosts.map((c) => ({
        notes: c.notes,
        totalAmount: c.totalAmount,
        splits: c.splits.map((s) => ({
          memberId: s.memberId,
          amount: s.amount,
          notes: s.notes,
        })),
      }))
    );
  }, [totalAmount, members, tasks, productionCosts]);

  const totalTasksWeight = useMemo(() => {
    return tasks.reduce((sum, t) => sum + (Number(t.weight) || 0), 0);
  }, [tasks]);

  // Contributor management (berbasis Master Data Staff & TeamRole)
  function handleAddMasterMember() {
    if (!selectedStaffId || !selectedStaffName) {
      toast.error("Pilih staf dari Master Data terlebih dahulu");
      return;
    }
    if (members.some((m) => m.staffId === selectedStaffId)) {
      toast.error(`${selectedStaffName} sudah ada di daftar kontributor`);
      return;
    }

    const newMember: PlanMember = {
      id: generateClientMemberId(),
      staffId: selectedStaffId,
      name: selectedStaffName,
      teamRoleId: selectedTeamRoleId,
      teamRoleName: selectedTeamRoleName || null,
    };

    setMembers((prev) => [...prev, newMember]);
    if (selectedTeamRoleId && selectedTeamRoleName) {
      setTeamRoles((prev) =>
        prev.some((r) => r.id === selectedTeamRoleId)
          ? prev
          : [...prev, { id: selectedTeamRoleId, name: selectedTeamRoleName }]
      );
    }

    setSelectedStaffId(null);
    setSelectedStaffName("");
    setSelectedTeamRoleId(null);
    setSelectedTeamRoleName("");
    setAddMemberOpen(false);
    toast.success(`${newMember.name} ditambahkan ke kontributor`);
  }

  function handleUpdateMemberRole(memberId: string, nextRoleId: string | null) {
    const matchedRole = nextRoleId
      ? teamRoles.find((r) => r.id === nextRoleId) ?? null
      : null;
    setMembers((prev) =>
      prev.map((m) =>
        m.id === memberId
          ? {
              ...m,
              teamRoleId: nextRoleId,
              teamRoleName: matchedRole?.name ?? null,
            }
          : m
      )
    );
  }

  function handleRemoveMember(memberId: string) {
    const target = members.find((m) => m.id === memberId);
    setMembers((prev) => prev.filter((m) => m.id !== memberId));
    // Hapus memberId dari task assignees
    setTasks((prev) =>
      prev.map((t) => ({
        ...t,
        assigneeMemberIds: t.assigneeMemberIds.filter((id) => id !== memberId),
      }))
    );
    // Hapus split biaya produksi milik member ini
    setProductionCosts((prev) =>
      prev.map((c) => {
        const updatedSplits = c.splits.filter((s) => s.memberId !== memberId);
        const nextTotal = updatedSplits.reduce(
          (sum, s) => sum + (Number(s.amount) || 0),
          0
        );
        return {
          ...c,
          splits: updatedSplits,
          totalAmount: updatedSplits.length > 0 ? nextTotal : c.totalAmount,
        };
      })
    );
    toast.info(`${target?.name ?? "Kontributor"} dihapus dari daftar kontributor`);
  }

  // Production Cost management (berbasis memberId)
  function handleAddProductionCostItem() {
    const firstMember = members[0];
    const newItem: ProductionCostItem = {
      notes: "",
      totalAmount: 0,
      splits: firstMember
        ? [{ memberId: firstMember.id, memberName: firstMember.name, amount: 0, notes: "" }]
        : [],
    };
    setProductionCosts((prev) => [...prev, newItem]);
  }

  function handleRemoveProductionCostItem(index: number) {
    setProductionCosts((prev) => prev.filter((_, idx) => idx !== index));
  }

  function handleUpdateProductionCostNotes(index: number, notes: string) {
    setProductionCosts((prev) => {
      const current = prev[index];
      if (!current) return prev;
      const next = [...prev];
      next[index] = { ...current, notes };
      return next;
    });
  }

  function handleUpdateProductionCostAmount(index: number, nextAmount: number) {
    setProductionCosts((prev) => {
      const current = prev[index];
      if (!current) return prev;
      const next = [...prev];
      next[index] = { ...current, totalAmount: Math.max(0, nextAmount) };
      return next;
    });
  }

  function handleAddSplit(itemIndex: number) {
    setProductionCosts((prev) => {
      const current = prev[itemIndex];
      if (!current) return prev;
      const next = [...prev];
      const existingMemberIds = new Set(
        current.splits.map((s) => s.memberId).filter((id): id is string => Boolean(id))
      );
      const available = members.find((m) => !existingMemberIds.has(m.id));
      const defaultMember = available ?? members[0] ?? null;

      const updatedSplits: ProductionCostSplit[] = [
        ...current.splits,
        {
          memberId: defaultMember ? defaultMember.id : null,
          memberName: defaultMember ? defaultMember.name : "Vendor / Eksternal",
          amount: 0,
          notes: "",
        },
      ];
      const nextTotal = updatedSplits.reduce(
        (sum, s) => sum + (Number(s.amount) || 0),
        0
      );
      next[itemIndex] = { ...current, splits: updatedSplits, totalAmount: nextTotal };
      return next;
    });
  }

  function handleRemoveSplit(itemIndex: number, splitIndex: number) {
    setProductionCosts((prev) => {
      const current = prev[itemIndex];
      if (!current) return prev;
      const next = [...prev];
      const updatedSplits = current.splits.filter((_, sIdx) => sIdx !== splitIndex);
      const nextTotal = updatedSplits.reduce(
        (sum, s) => sum + (Number(s.amount) || 0),
        0
      );
      next[itemIndex] = { ...current, splits: updatedSplits, totalAmount: nextTotal };
      return next;
    });
  }

  function handleUpdateSplit(
    itemIndex: number,
    splitIndex: number,
    updates: Partial<ProductionCostSplit>
  ) {
    setProductionCosts((prev) => {
      const current = prev[itemIndex];
      if (!current) return prev;
      const targetSplit = current.splits[splitIndex];
      if (!targetSplit) return prev;
      const next = [...prev];
      const updatedSplits: ProductionCostSplit[] = [...current.splits];
      updatedSplits[splitIndex] = {
        ...targetSplit,
        ...updates,
      };
      const nextTotal = updatedSplits.reduce(
        (sum, s) => sum + (Number(s.amount) || 0),
        0
      );
      next[itemIndex] = { ...current, splits: updatedSplits, totalAmount: nextTotal };
      return next;
    });
  }

  // Task management (berbasis memberId)
  function handleUpdateTask(index: number, updates: Partial<PlanTask>) {
    setTasks((prev) => {
      const current = prev[index];
      if (!current) return prev;
      const next = [...prev];
      next[index] = { ...current, ...updates };
      return next;
    });
  }

  function handleToggleAllTeam(index: number) {
    setTasks((prev) => {
      const current = prev[index];
      if (!current) return prev;
      const next = [...prev];
      const isNowAllTeam = !current.isAllTeam;
      next[index] = {
        ...current,
        isAllTeam: isNowAllTeam,
        assigneeMemberIds: [],
      };
      return next;
    });
  }

  function handleToggleAssignee(index: number, memberId: string) {
    setTasks((prev) => {
      const current = prev[index];
      if (!current) return prev;
      const next = [...prev];
      const exists = current.assigneeMemberIds.includes(memberId);
      const newAssignees = exists
        ? current.assigneeMemberIds.filter((id) => id !== memberId)
        : [...current.assigneeMemberIds, memberId];

      next[index] = {
        ...current,
        isAllTeam: false,
        assigneeMemberIds: newAssignees,
      };
      return next;
    });
  }

  function handleAddTask() {
    const nextOrder = tasks.length + 1;
    const newTask: PlanTask = {
      orderNumber: nextOrder,
      title: `Tahapan Baru #${nextOrder}`,
      weight: 5,
      details: "",
      isAllTeam: false,
      assigneeMemberIds: [],
      notes: "",
    };
    setTasks((prev) => [...prev, newTask]);
  }

  function handleRemoveTask(index: number) {
    setTasks((prev) => {
      const next = prev.filter((_, idx) => idx !== index);
      return next.map((t, idx) => ({ ...t, orderNumber: idx + 1 }));
    });
  }

  function handleResetTemplate() {
    if (
      !window.confirm(
        "Reset seluruh tahapan kerja ke 13 template default berbasis peran tim (TeamRole)?"
      )
    ) {
      return;
    }

    const defaultTasks: PlanTask[] = DEFAULT_CONTRIBUTION_TASKS.map((t) => ({
      orderNumber: t.orderNumber,
      title: t.title,
      weight: t.weight,
      details: t.details,
      isAllTeam: t.isAllTeam,
      assigneeMemberIds: resolveDefaultTaskAssigneeMemberIds(t, members),
      notes: t.notes ?? "",
    }));

    setTasks(defaultTasks);
    toast.success("Tahapan kerja di-reset ke template standar");
  }

  function buildSavePayload(targetStatus: string) {
    return {
      title,
      brandId,
      totalAmount,
      objective,
      planType,
      howTo,
      notes,
      status: targetStatus,
      members: members.map((m) => ({
        id: m.id,
        staffId: m.staffId,
        teamRoleId: m.teamRoleId ?? null,
      })),
      tasks: tasks.map((t, idx) => ({
        orderNumber: t.orderNumber || idx + 1,
        title: t.title,
        weight: t.weight,
        details: t.details ?? "",
        isAllTeam: t.isAllTeam,
        assigneeMemberIds: t.isAllTeam ? [] : t.assigneeMemberIds,
        notes: t.notes ?? "",
      })),
      productionCosts: productionCosts.map((c) => ({
        notes: c.notes ?? "",
        totalAmount: c.totalAmount,
        splits: c.splits.map((s) => ({
          memberId: s.memberId ?? null,
          amount: s.amount,
          notes: s.notes ?? "",
        })),
      })),
    };
  }

  async function handleSave(newStatus?: string) {
    const targetStatus = newStatus || status;
    setSaving(true);
    try {
      const res = await fetch(`/api/inhouse/contributions/${planId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(buildSavePayload(targetStatus)),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Gagal menyimpan perubahan");

      if (data.plan) {
        applyPlanState(data.plan as PlanData);
      } else if (newStatus) {
        setStatus(newStatus);
      }

      toast.success(
        newStatus === "ACTIVE"
          ? "Contribution plan diaktifkan!"
          : "Contribution plan berhasil disimpan"
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal menyimpan");
    } finally {
      setSaving(false);
    }
  }

  async function handleExportPdf() {
    setExportingPdf(true);
    try {
      const saveRes = await fetch(`/api/inhouse/contributions/${planId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(buildSavePayload(status)),
      });
      const saveJson = await saveRes.json().catch(() => ({}));
      if (!saveRes.ok) {
        throw new Error(saveJson.error || "Gagal menyimpan sebelum export PDF");
      }
      if (saveJson.plan) {
        applyPlanState(saveJson.plan as PlanData);
      }

      const res = await fetch(`/api/inhouse/contributions/${planId}/pdf`);
      if (!res.ok) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(errJson.error || "Gagal mengunduh PDF");
      }

      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      const safeName = title.toLowerCase().replace(/[^a-z0-9]+/g, "-");
      a.download = `${safeName || "laporan-kontribusi"}.pdf`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      toast.success("Laporan PDF berhasil di-download");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Gagal download PDF");
    } finally {
      setExportingPdf(false);
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center py-24 text-muted-foreground gap-2">
        <Loader2 className="h-5 w-5 animate-spin" />
        <span>Memuat detail contribution plan...</span>
      </div>
    );
  }

  return (
    <div className="container mx-auto py-8 px-6 max-w-6xl space-y-8">
      {/* Top Header & Action buttons */}
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b">
        <div className="flex items-center gap-3">
          <Button asChild variant="ghost" size="sm">
            <Link href="/dashboard/inhouse/contributions">
              <ArrowLeft className="h-4 w-4 mr-1" />
              Kembali
            </Link>
          </Button>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-bold">{title || "Contribution Plan"}</h1>
              <Badge
                variant="outline"
                className={
                  status === "DRAFT"
                    ? "border-amber-400 bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300 text-xs font-semibold"
                    : status === "ACTIVE"
                      ? "border-emerald-400 bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300 text-xs font-semibold"
                      : "text-xs"
                }
              >
                {status}
              </Badge>
            </div>
            <p className="text-xs text-muted-foreground mt-0.5">
              Sesuaikan bobot job, tentukan PIC kontributor berbasis Master Data, dan hitung pembagian fee.
            </p>
          </div>
        </div>

        {canWrite && (
          <div className="flex items-center gap-2">
            {status === "DRAFT" && (
              <Button
                variant="default"
                size="sm"
                onClick={() => handleSave("ACTIVE")}
                disabled={saving || exportingPdf}
                className="bg-emerald-600 hover:bg-emerald-700 text-white gap-1.5"
              >
                <CheckCircle className="h-4 w-4" />
                Aktifkan Plan
              </Button>
            )}
            <Button
              variant="outline"
              onClick={handleExportPdf}
              disabled={exportingPdf || saving}
              className="gap-1.5"
            >
              {exportingPdf ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Download className="h-4 w-4" />
              )}
              Export PDF
            </Button>
            <Button
              onClick={() => handleSave()}
              disabled={saving || exportingPdf}
              className="gap-1.5"
            >
              {saving ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Save className="h-4 w-4" />
              )}
              Simpan Perubahan
            </Button>
          </div>
        )}
      </div>

      {/* Plan Meta & Budget Card */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base flex items-center justify-between">
            <span>
              {canReadSensitive
                ? "Informasi Brand & Total Kontrak"
                : "Informasi Brand & Plan"}
            </span>
            {canReadSensitive && (
              <Badge variant="outline" className="text-xs font-normal">
                {formatRupiah(totalAmount)}
              </Badge>
            )}
          </CardTitle>
        </CardHeader>
        <CardContent>
          <fieldset
            disabled={!canWrite}
            className="grid grid-cols-1 md:grid-cols-3 gap-4 disabled:opacity-90"
          >
            <div className="space-y-1.5">
              <Label htmlFor="plan-title">Judul Contribution Plan</Label>
              <Input
                id="plan-title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Contribution Plan CAU - Brand ABC"
              />
            </div>

            <div className="space-y-1.5">
              <Label>Brand / Klien</Label>
              <MasterCombobox
                endpoint="/api/master/brands"
                value={brandId}
                selectedLabel={brandName}
                onChange={(id, item) => {
                  setBrandId(id);
                  setBrandName(item?.name ?? "");
                }}
                placeholder="— Pilih brand dari Master Data —"
                searchPlaceholder="Cari atau tambah brand..."
                allowCreate={canWrite && canCreateMaster}
                disabled={!canWrite}
                createLabel="Tambah brand baru"
                renderMeta={(it) => it.industry ?? null}
              />
            </div>

            {canReadSensitive && (
              <div className="space-y-1.5">
                <Label htmlFor="total-amount">Total Brand Masuk (Rp)</Label>
                <Input
                  id="total-amount"
                  type="number"
                  min="0"
                  step="10000"
                  value={totalAmount}
                  onChange={(e) =>
                    setTotalAmount(parseInt(e.target.value, 10) || 0)
                  }
                />
              </div>
            )}

            <div className="space-y-1.5 md:col-span-2">
              <Label htmlFor="plan-objective">Objective (Tujuan)</Label>
              <Input
                id="plan-objective"
                value={objective}
                onChange={(e) => setObjective(e.target.value)}
                placeholder="Membagi skema pembagian kerja..."
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="plan-type">Skema / Type</Label>
              <Input
                id="plan-type"
                value={planType}
                onChange={(e) => setPlanType(e.target.value)}
                placeholder="Type A, dll."
              />
            </div>
          </fieldset>
        </CardContent>
      </Card>

      {/* Section: Anggota Kontributor */}
      <Card>
        <CardHeader className="pb-3 flex flex-row items-center justify-between">
          <div>
            <CardTitle className="text-base flex items-center gap-2">
              <Users className="h-4 w-4 text-primary" />
              <span>Daftar Tim Kontributor</span>
              <Badge variant="secondary" className="text-xs">
                {members.length} Orang
              </Badge>
            </CardTitle>
            <p className="text-xs text-muted-foreground mt-0.5">
              Anggota diambil dari Master Data Staf dengan peran kerja dari Master Peran Tim (TeamRole).
            </p>
          </div>

          {canWrite && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => setAddMemberOpen(true)}
              className="gap-1.5"
            >
              <UserPlus className="h-3.5 w-3.5" />
              Tambah Kontributor
            </Button>
          )}
        </CardHeader>
        <CardContent>
          <div className="flex flex-wrap gap-2">
            {members.length === 0 ? (
              <p className="text-xs text-muted-foreground italic">
                {canWrite
                  ? 'Belum ada kontributor dipilih. Klik "Tambah Kontributor" di atas.'
                  : "Belum ada kontributor dipilih."}
              </p>
            ) : (
              members.map((m) => {
                const roleOptions =
                  m.teamRoleId && !teamRoles.some((r) => r.id === m.teamRoleId)
                    ? [
                        ...teamRoles,
                        { id: m.teamRoleId, name: m.teamRoleName || "Peran nonaktif" },
                      ]
                    : teamRoles;
                return (
                  <div
                    key={m.id}
                    className="flex items-center gap-2 px-3 py-1.5 bg-muted/80 rounded-full text-xs font-medium border"
                  >
                    <span>{m.name}</span>
                    {canWrite ? (
                      <select
                        aria-label={`Peran tim untuk ${m.name}`}
                        value={m.teamRoleId ?? ""}
                        onChange={(e) =>
                          handleUpdateMemberRole(
                            m.id,
                            e.target.value ? e.target.value : null
                          )
                        }
                        className="h-6 rounded-full border bg-background px-2 text-[11px] text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                      >
                        <option value="">Tanpa Peran</option>
                        {roleOptions.map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.name}
                          </option>
                        ))}
                      </select>
                    ) : (
                      m.teamRoleName && (
                        <span className="text-[10px] text-muted-foreground">
                          ({m.teamRoleName})
                        </span>
                      )
                    )}
                    {canWrite && (
                      <button
                        type="button"
                        onClick={() => handleRemoveMember(m.id)}
                        className="text-muted-foreground hover:text-destructive transition ml-0.5"
                        title="Hapus dari kontributor"
                      >
                        ×
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </CardContent>
      </Card>

      {/* Section: Biaya Produksi (Production Cost) */}
      {canReadSensitive && (
        <Card className="border-amber-500/30">
          <CardHeader className="pb-3 flex flex-row items-center justify-between">
            <div>
              <div className="flex items-center gap-2">
                <CardTitle className="text-base flex items-center gap-2">
                  <Receipt className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                  <span>Biaya Produksi (Production Cost)</span>
                  <Badge
                    variant="outline"
                    className="text-xs bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300 border-amber-300"
                  >
                    {formatRupiah(calculation.totalProductionCost)}
                  </Badge>
                </CardTitle>
              </div>
              <p className="text-xs text-muted-foreground mt-0.5">
                Biaya operasional produksi. Biaya ini mengurangi pemasukan brand, dan uang yang terlibat akan langsung ditambahkan ke kontributor terkait di luar persentase.
              </p>
            </div>

            {canWrite && (
              <Button
                size="sm"
                variant="outline"
                onClick={handleAddProductionCostItem}
                className="gap-1.5 border-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/40"
              >
                <Plus className="h-3.5 w-3.5" />
                Tambah Biaya Produksi
              </Button>
            )}
          </CardHeader>
          <CardContent className="space-y-4">
            {productionCosts.length === 0 ? (
              <div className="py-6 text-center border border-dashed rounded-lg bg-muted/20">
                <p className="text-xs text-muted-foreground">
                  {canWrite
                    ? 'Belum ada biaya produksi. Klik "Tambah Biaya Produksi" jika proyek ini memiliki pengeluaran alat, transport, konsumsi, atau sewa.'
                    : "Belum ada biaya produksi."}
                </p>
              </div>
            ) : (
              <fieldset disabled={!canWrite} className="space-y-3 disabled:opacity-90">
                {productionCosts.map((item, itemIdx) => (
                  <div
                    key={item.id ?? itemIdx}
                    className="p-3.5 rounded-lg border bg-card/60 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex-1 min-w-[240px]">
                        <Label className="text-xs font-semibold text-muted-foreground mb-1 block">
                          Keterangan / Pos Biaya #{itemIdx + 1}
                        </Label>
                        <Input
                          value={item.notes}
                          onChange={(e) =>
                            handleUpdateProductionCostNotes(itemIdx, e.target.value)
                          }
                          placeholder="e.g. Sewa Kamera & Lighting, Bensin & Tol, Properti Shoot"
                          className="text-xs h-8"
                        />
                      </div>
                      <div className="flex items-center gap-3">
                        {item.splits.length === 0 ? (
                          <div className="w-36">
                            <Label className="text-[10px] text-muted-foreground block mb-1">
                              Total Flat (Rp)
                            </Label>
                            <Input
                              type="number"
                              min="0"
                              step="10000"
                              value={item.totalAmount || ""}
                              onChange={(e) =>
                                handleUpdateProductionCostAmount(
                                  itemIdx,
                                  parseInt(e.target.value, 10) || 0
                                )
                              }
                              placeholder="0"
                              className="h-8 text-xs font-medium"
                            />
                          </div>
                        ) : (
                          <div className="text-right">
                            <span className="text-[10px] text-muted-foreground block">
                              Total Pos Ini
                            </span>
                            <span className="text-xs font-bold text-amber-700 dark:text-amber-400">
                              {formatRupiah(item.totalAmount)}
                            </span>
                          </div>
                        )}
                        {canWrite && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => handleRemoveProductionCostItem(itemIdx)}
                            className="h-8 w-8 p-0 text-muted-foreground hover:text-destructive"
                            title="Hapus pos biaya ini"
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        )}
                      </div>
                    </div>

                    {/* Sub-alokasi Orang Terlibat & Biaya per Orang */}
                    <div className="bg-muted/40 p-2.5 rounded-md border space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-semibold text-muted-foreground">
                          Orang yang Terlibat & Biaya per Person:
                        </span>
                        {canWrite && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => handleAddSplit(itemIdx)}
                            className="h-6 text-[11px] px-2 gap-1 text-primary hover:text-primary"
                          >
                            <Plus className="h-3 w-3" />
                            Tambah Orang Terlibat
                          </Button>
                        )}
                      </div>

                      {item.splits.length === 0 ? (
                        <p className="text-[11px] text-muted-foreground italic py-1">
                          Belum ada orang dialokasikan untuk biaya ini (dihitung sebagai biaya flat). Klik &quot;+ Tambah Orang Terlibat&quot; untuk membagi per kontributor.
                        </p>
                      ) : (
                        <div className="space-y-1.5">
                          {item.splits.map((split, sIdx) => (
                            <div
                              key={split.id ?? sIdx}
                              className="flex flex-wrap items-center gap-2 text-xs"
                            >
                              {/* Member Dropdown keyed by memberId */}
                              <select
                                value={split.memberId ?? EXTERNAL_SPLIT_VALUE}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  if (val === EXTERNAL_SPLIT_VALUE) {
                                    handleUpdateSplit(itemIdx, sIdx, {
                                      memberId: null,
                                      memberName: "Vendor / Eksternal",
                                    });
                                  } else {
                                    const chosen = members.find((m) => m.id === val);
                                    handleUpdateSplit(itemIdx, sIdx, {
                                      memberId: val,
                                      memberName: chosen?.name ?? "",
                                    });
                                  }
                                }}
                                className="h-8 px-2 text-xs rounded-md border bg-background text-foreground focus:outline-none focus:ring-1 focus:ring-primary w-48"
                              >
                                {members.map((m) => (
                                  <option key={m.id} value={m.id}>
                                    {m.name} {m.teamRoleName ? `(${m.teamRoleName})` : ""}
                                  </option>
                                ))}
                                <option value={EXTERNAL_SPLIT_VALUE}>
                                  Vendor Eksternal / Kas Umum
                                </option>
                              </select>

                              {/* Amount Input */}
                              <div className="flex items-center gap-1 w-36">
                                <span className="text-[11px] text-muted-foreground">
                                  Rp
                                </span>
                                <Input
                                  type="number"
                                  min="0"
                                  step="10000"
                                  value={split.amount || ""}
                                  onChange={(e) =>
                                    handleUpdateSplit(itemIdx, sIdx, {
                                      amount: Math.max(
                                        0,
                                        parseInt(e.target.value, 10) || 0
                                      ),
                                    })
                                  }
                                  placeholder="0"
                                  className="h-8 text-xs font-medium"
                                />
                              </div>

                              {/* Split specific note */}
                              <Input
                                value={split.notes || ""}
                                onChange={(e) =>
                                  handleUpdateSplit(itemIdx, sIdx, {
                                    notes: e.target.value,
                                  })
                                }
                                placeholder="Notes per orang (opsional)"
                                className="h-8 text-xs flex-1 min-w-[140px]"
                              />

                              {/* Remove Split */}
                              {canWrite && (
                                <button
                                  type="button"
                                  onClick={() => handleRemoveSplit(itemIdx, sIdx)}
                                  className="h-7 w-7 text-muted-foreground hover:text-destructive flex items-center justify-center rounded transition"
                                  title="Hapus orang ini dari pos biaya"
                                >
                                  ×
                                </button>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </fieldset>
            )}

            {/* Bottom calculation recap bar */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t text-xs">
              <div className="flex flex-wrap items-center gap-4 text-muted-foreground">
                <span>
                  Total Brand Masuk:{" "}
                  <strong className="text-foreground">
                    {formatRupiah(totalAmount)}
                  </strong>
                </span>
                <span>
                  Total Biaya Produksi:{" "}
                  <strong className="text-amber-700 dark:text-amber-400">
                    - {formatRupiah(calculation.totalProductionCost)}
                  </strong>
                </span>
              </div>
              <div className="text-right">
                <span className="text-muted-foreground">
                  Sisa Pemasukan Brand (Net Dibagi via Bobot Job):{" "}
                </span>
                <strong className="text-primary font-bold text-sm ml-1">
                  {formatRupiah(calculation.netBrandAmount)}
                </strong>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Section: Ringkasan Per Orang (Live Results Display) */}
      <Card className="border-primary/40 bg-gradient-to-br from-background via-background to-primary/5">
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="text-base flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-primary" />
                <span>
                  {canReadSensitive
                    ? "Ringkasan Per Orang (Hasil Pembagian Fee)"
                    : "Ringkasan Kontribusi Per Orang"}
                </span>
              </CardTitle>
              <p className="text-xs text-muted-foreground mt-0.5">
                {canReadSensitive
                  ? "Uang yang diterima dihitung dari akumulasi bobot job (berdasarkan sisa brand) ditambah biaya produksi masing-masing orang."
                  : "Persentase kontribusi berdasarkan akumulasi bobot job masing-masing anggota tim."}
              </p>
            </div>
            {canReadSensitive && (
              <div className="text-right">
                <span className="text-xs text-muted-foreground block">
                  Total Didistribusikan:
                </span>
                <span className="text-sm font-bold text-primary">
                  {formatRupiah(calculation.totalDistributedAmount)}
                </span>
              </div>
            )}
          </div>
        </CardHeader>
        <CardContent>
          <div className="border rounded-lg overflow-hidden bg-card">
            <table className="w-full text-sm">
              <thead className="bg-muted/70 text-xs font-semibold text-muted-foreground">
                <tr>
                  <th className="py-2.5 px-4 text-left">Nama Kontributor</th>
                  <th className="py-2.5 px-4 text-center">Persentase (%)</th>
                  {canReadSensitive && (
                    <>
                      <th className="py-2.5 px-4 text-right">Fee Persen (Rp)</th>
                      <th className="py-2.5 px-4 text-right">Biaya Produksi (Rp)</th>
                      <th className="py-2.5 px-4 text-right">Total Diterima (Rp)</th>
                    </>
                  )}
                  <th className="py-2.5 px-4 text-left">Detail Kontribusi Job</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {calculation.memberResults.map((m) => (
                  <tr key={m.memberId} className="hover:bg-muted/30">
                    <td className="py-3 px-4 font-semibold text-foreground">
                      <div>{m.name}</div>
                      {m.teamRoleName && (
                        <div className="text-[11px] font-normal text-muted-foreground">
                          {m.teamRoleName}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4 text-center font-bold text-primary">
                      {m.percentage.toFixed(1).replace(".", ",")}%
                    </td>
                    {canReadSensitive && (
                      <>
                        <td className="py-3 px-4 text-right font-medium text-muted-foreground">
                          {formatRupiah(m.feeFromPercentage)}
                        </td>
                        <td className="py-3 px-4 text-right">
                          {m.productionCost > 0 ? (
                            <span className="font-semibold text-amber-700 dark:text-amber-400">
                              +{formatRupiah(m.productionCost)}
                            </span>
                          ) : (
                            <span className="text-muted-foreground text-xs">-</span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right font-bold text-foreground">
                          {formatRupiah(m.amount)}
                        </td>
                      </>
                    )}
                    <td className="py-3 px-4">
                      <div className="flex flex-wrap gap-1 max-w-md">
                        {m.breakdown.length === 0 ? (
                          <span className="text-xs text-muted-foreground italic">
                            Belum ada job dialokasikan
                          </span>
                        ) : (
                          m.breakdown.map((b, bIdx) => (
                            <Badge
                              key={bIdx}
                              variant="secondary"
                              className="text-[10px] py-0 px-1.5 font-normal"
                              title={`${b.taskTitle} (${b.shareWeight.toFixed(2)}%)`}
                            >
                              {b.taskTitle.slice(0, 18)}
                              {b.taskTitle.length > 18 ? "..." : ""} (
                              {b.shareWeight.toFixed(1)}%)
                            </Badge>
                          ))
                        )}
                      </div>
                    </td>
                  </tr>
                ))}

                {calculation.unallocatedPercentage > 0 && (
                  <tr className="bg-amber-500/10 text-amber-900 dark:text-amber-200">
                    <td className="py-3 px-4 font-semibold">
                      Kas Tim / Unassigned
                    </td>
                    <td className="py-3 px-4 text-center font-bold">
                      {calculation.unallocatedPercentage
                        .toFixed(1)
                        .replace(".", ",")}
                      %
                    </td>
                    {canReadSensitive && (
                      <>
                        <td className="py-3 px-4 text-right font-bold">
                          {formatRupiah(calculation.unallocatedAmount)}
                        </td>
                        <td className="py-3 px-4 text-right font-semibold text-muted-foreground text-xs">
                          -
                        </td>
                        <td className="py-3 px-4 text-right font-bold">
                          {formatRupiah(calculation.unallocatedAmount)}
                        </td>
                      </>
                    )}
                    <td className="py-3 px-4 text-xs text-muted-foreground">
                      Bobot job yang belum dialokasikan PIC atau disimpan untuk kas tim
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      {/* Section: Action Plan Table (13 Tahapan & Custom Tasks) */}
      <Card>
        <CardHeader className="pb-3 flex flex-row items-center justify-between">
          <div>
            <div className="flex items-center gap-3">
              <CardTitle className="text-base">
                Tahapan Kerja (Action Plan) & Bobot
              </CardTitle>
              {totalTasksWeight === 100 ? (
                <Badge className="bg-emerald-600 hover:bg-emerald-700 text-white gap-1 text-xs">
                  <CheckCircle className="h-3 w-3" />
                  Total Bobot Pas 100%
                </Badge>
              ) : (
                <Badge variant="destructive" className="gap-1 text-xs">
                  <AlertCircle className="h-3 w-3" />
                  Total Bobot: {totalTasksWeight}% (
                  {totalTasksWeight < 100
                    ? `Kurang ${100 - totalTasksWeight}%`
                    : `Kelebihan ${totalTasksWeight - 100}%`}
                  )
                </Badge>
              )}
            </div>
            <p className="text-xs text-muted-foreground mt-0.5">
              Sesuaikan nama tahapan, bobot persentase, penugasan All Team vs PIC,
              serta notes.
            </p>
          </div>

          {canWrite && (
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                variant="ghost"
                onClick={handleResetTemplate}
                className="text-xs text-muted-foreground hover:text-foreground"
              >
                <RotateCcw className="h-3.5 w-3.5 mr-1" />
                Reset Template
              </Button>
              <Button size="sm" onClick={handleAddTask} className="gap-1.5">
                <Plus className="h-3.5 w-3.5" />
                Tambah Tahapan
              </Button>
            </div>
          )}
        </CardHeader>
        <CardContent className="space-y-4">
          <fieldset
            disabled={!canWrite}
            className="border rounded-lg overflow-x-auto disabled:opacity-90"
          >
            <table className="w-full text-xs">
              <thead className="bg-muted/60 font-semibold text-muted-foreground border-b">
                <tr>
                  <th className="py-2 px-3 text-left w-12">No</th>
                  <th className="py-2 px-3 text-left min-w-[180px]">
                    Tahapan (Action Plan)
                  </th>
                  <th className="py-2 px-3 text-center w-24">Bobot (%)</th>
                  <th className="py-2 px-3 text-left min-w-[260px]">
                    PIC / Kontributor
                  </th>
                  <th className="py-2 px-3 text-left min-w-[220px]">Details</th>
                  <th className="py-2 px-3 text-left min-w-[160px]">Notes</th>
                  {canWrite && <th className="py-2 px-3 text-center w-12">Aksi</th>}
                </tr>
              </thead>
              <tbody className="divide-y">
                {tasks.map((task, idx) => (
                  <tr key={task.id ?? idx} className="hover:bg-muted/20">
                    <td className="py-2 px-3 font-semibold text-muted-foreground">
                      {task.orderNumber}
                    </td>
                    <td className="py-2 px-3">
                      <Input
                        value={task.title}
                        onChange={(e) =>
                          handleUpdateTask(idx, { title: e.target.value })
                        }
                        className="h-8 text-xs font-medium"
                        placeholder="Nama tahapan..."
                      />
                    </td>
                    <td className="py-2 px-3">
                      <div className="flex items-center gap-1 justify-center">
                        <Input
                          type="number"
                          step="0.5"
                          min="0"
                          max="100"
                          value={task.weight}
                          onChange={(e) =>
                            handleUpdateTask(idx, {
                              weight: parseFloat(e.target.value) || 0,
                            })
                          }
                          className="h-8 w-16 text-center text-xs font-bold"
                        />
                        <span className="text-muted-foreground font-semibold">%</span>
                      </div>
                    </td>
                    <td className="py-2 px-3">
                      <div className="flex flex-col gap-1.5">
                        <div className="flex items-center gap-1.5">
                          <Button
                            type="button"
                            size="sm"
                            variant={task.isAllTeam ? "default" : "outline"}
                            className="h-6 text-[11px] px-2 py-0"
                            onClick={() => handleToggleAllTeam(idx)}
                          >
                            All team ({members.length})
                          </Button>
                        </div>

                        {!task.isAllTeam && (
                          <div className="flex flex-wrap gap-1">
                            {members.map((m) => {
                              const isSelected = task.assigneeMemberIds.includes(m.id);
                              return (
                                <button
                                  key={m.id}
                                  type="button"
                                  onClick={() => handleToggleAssignee(idx, m.id)}
                                  className={`text-[10px] px-2 py-0.5 rounded transition ${
                                    isSelected
                                      ? "bg-primary text-primary-foreground font-semibold"
                                      : "bg-muted text-muted-foreground hover:bg-muted/80"
                                  }`}
                                >
                                  {m.name}
                                </button>
                              );
                            })}
                            {task.assigneeMemberIds.length === 0 && (
                              <span className="text-[10px] text-amber-600 dark:text-amber-400 italic">
                                Belum ada PIC
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    </td>
                    <td className="py-2 px-3">
                      <Input
                        value={task.details || ""}
                        onChange={(e) =>
                          handleUpdateTask(idx, { details: e.target.value })
                        }
                        className="h-8 text-xs text-muted-foreground"
                        placeholder="Keterangan detail..."
                      />
                    </td>
                    <td className="py-2 px-3">
                      <Input
                        value={task.notes || ""}
                        onChange={(e) =>
                          handleUpdateTask(idx, { notes: e.target.value })
                        }
                        className="h-8 text-xs text-muted-foreground"
                        placeholder="Notes (mis. siapa yg gak ikut)..."
                      />
                    </td>
                    {canWrite && (
                      <td className="py-2 px-3 text-center">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => handleRemoveTask(idx)}
                          className="h-7 w-7 p-0 text-muted-foreground hover:text-destructive"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </fieldset>
        </CardContent>
      </Card>

      {/* Bottom Save bar */}
      <div className="flex items-center justify-between pt-4 border-t">
        <Button asChild variant="outline" size="sm">
          <Link href="/dashboard/inhouse/contributions">
            <ArrowLeft className="h-4 w-4 mr-1" />
            Kembali ke Daftar
          </Link>
        </Button>

        {canWrite && (
          <div className="flex items-center gap-2">
            {status === "DRAFT" && (
              <Button
                variant="default"
                size="sm"
                onClick={() => handleSave("ACTIVE")}
                disabled={saving || exportingPdf}
                className="bg-emerald-600 hover:bg-emerald-700 text-white gap-1.5"
              >
                <CheckCircle className="h-4 w-4" />
                Aktifkan Plan
              </Button>
            )}
            <Button
              variant="outline"
              onClick={handleExportPdf}
              disabled={exportingPdf || saving}
              className="gap-1.5"
            >
              {exportingPdf ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Download className="h-4 w-4" />
              )}
              Export PDF
            </Button>
            <Button
              onClick={() => handleSave()}
              disabled={saving || exportingPdf}
              className="gap-1.5"
            >
              {saving ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Save className="h-4 w-4" />
              )}
              Simpan Perubahan
            </Button>
          </div>
        )}
      </div>

      {/* Modal: Tambah Kontributor dari Master Data Staff + TeamRole */}
      {canWrite && (
        <Dialog open={addMemberOpen} onOpenChange={setAddMemberOpen}>
          <DialogContent className="sm:max-w-[480px]">
            <DialogHeader>
              <DialogTitle>Tambah Tim Kontributor</DialogTitle>
            </DialogHeader>

            <div className="py-3 space-y-4">
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">
                  Staf / Kontributor (Master Data) *
                </Label>
                <MasterCombobox
                  endpoint="/api/master/staff"
                  value={selectedStaffId}
                  selectedLabel={selectedStaffName}
                  onChange={(id, item) => {
                    setSelectedStaffId(id);
                    setSelectedStaffName(item?.name ?? "");
                  }}
                  placeholder="— Pilih staf internal atau eksternal —"
                  searchPlaceholder="Cari atau tambah staf baru..."
                  allowCreate={canCreateMaster}
                  createLabel="Tambah staf eksternal baru"
                  buildCreatePayload={(name) => ({ name, type: "EXTERNAL" })}
                  renderMeta={(it) =>
                    it.type === "EXTERNAL" ? "Eksternal" : "Internal"
                  }
                />
              </div>

              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">
                  Peran Kerja / Team Role (Opsional)
                </Label>
                <MasterCombobox
                  endpoint="/api/master/team-roles"
                  value={selectedTeamRoleId}
                  selectedLabel={selectedTeamRoleName}
                  onChange={(id, item) => {
                    setSelectedTeamRoleId(id);
                    setSelectedTeamRoleName(item?.name ?? "");
                  }}
                  placeholder="— Pilih peran kerja (Creator, Editor, PM, dll.) —"
                  searchPlaceholder="Cari atau tambah peran tim..."
                  allowCreate={canCreateMaster}
                  createLabel="Tambah peran tim baru"
                />
              </div>
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setAddMemberOpen(false)}
              >
                Batal
              </Button>
              <Button
                type="button"
                onClick={handleAddMasterMember}
                disabled={!selectedStaffId}
              >
                Tambah Kontributor
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
