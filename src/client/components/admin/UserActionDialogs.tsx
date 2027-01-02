import { useState } from "react";
import { AlertBanner } from "../ui/AlertBanner";
import { ConfirmDialog } from "../ui/ConfirmDialog";
import { NIGERIAN_STATES } from "../../../shared/nigeria";
import type { MemberRole, MemberStatus } from "../../../shared/types";

export type BankActionKind = "verify" | "unverify" | "reset";

export interface ProfileEditValues {
  cityState: string;
  stateOfResidence: string | null;
  directoryListed: boolean;
  physicalCardAddress: string | null;
  note: string;
}

export function StatusActionDialog(props: {
  open: boolean;
  memberName: string;
  currentStatus: MemberStatus;
  isSelf: boolean;
  busy: boolean;
  onConfirm: (nextStatus: "active" | "suspended", note: string) => void;
  onCancel: () => void;
}) {
  if (!props.open) return null;
  return <StatusActionDialogBody key={`${props.memberName}:${props.currentStatus}`} {...props} />;
}

function StatusActionDialogBody({
  open,
  memberName,
  currentStatus,
  isSelf,
  busy,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  memberName: string;
  currentStatus: MemberStatus;
  isSelf: boolean;
  busy: boolean;
  onConfirm: (nextStatus: "active" | "suspended", note: string) => void;
  onCancel: () => void;
}) {
  const [note, setNote] = useState("");
  const targetStatus: "active" | "suspended" = currentStatus === "suspended" ? "active" : "suspended";
  const isSuspending = targetStatus === "suspended";

  return (
    <ConfirmDialog
      open={open}
      title={isSuspending ? "Pause Member Account?" : "Restore Member Account?"}
      description={
        isSuspending
          ? `Pausing ${memberName} immediately signs them out of all devices and blocks member access until restored.`
          : `Restore ${memberName}'s access to the Community Agent Program.`
      }
      confirmLabel={isSuspending ? "Pause Account" : "Restore Account"}
      tone={isSuspending ? "danger" : "emerald"}
      busy={busy}
      confirmDisabled={isSelf}
      onConfirm={() => onConfirm(targetStatus, note.trim())}
      onCancel={onCancel}
    >
      <div className="space-y-3">
        {isSelf && isSuspending && (
          <AlertBanner tone="warning">You cannot pause your own operator account.</AlertBanner>
        )}
        <label className="block space-y-1.5">
          <span className="block text-sm font-semibold text-ink">
            Audit note {isSuspending ? "(recommended)" : "(optional)"}
          </span>
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={3}
            maxLength={300}
            placeholder={
              isSuspending
                ? "Reason for pausing this account (saved to operator audit log)..."
                : "Reason for restoring access..."
            }
            className="input-field !min-h-[88px] text-sm"
          />
        </label>
      </div>
    </ConfirmDialog>
  );
}

export function RoleActionDialog(props: {
  open: boolean;
  memberName: string;
  currentRole: MemberRole;
  isSelf: boolean;
  busy: boolean;
  onConfirm: (nextRole: MemberRole, note: string) => void;
  onCancel: () => void;
}) {
  if (!props.open) return null;
  return <RoleActionDialogBody key={`${props.memberName}:${props.currentRole}`} {...props} />;
}

function RoleActionDialogBody({
  open,
  memberName,
  currentRole,
  isSelf,
  busy,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  memberName: string;
  currentRole: MemberRole;
  isSelf: boolean;
  busy: boolean;
  onConfirm: (nextRole: MemberRole, note: string) => void;
  onCancel: () => void;
}) {
  const [note, setNote] = useState("");
  const targetRole: MemberRole = currentRole === "operator" ? "member" : "operator";
  const isPromoting = targetRole === "operator";

  return (
    <ConfirmDialog
      open={open}
      title={isPromoting ? "Grant Operator Access?" : "Remove Operator Access?"}
      description={
        isPromoting
          ? `${memberName} will gain full access to member records, payouts, telemetry, and system configuration.`
          : `${memberName} will return to regular member permissions and lose access to the admin console.`
      }
      confirmLabel={isPromoting ? "Make Operator" : "Set as Member"}
      tone={isPromoting ? "gold" : "danger"}
      busy={busy}
      confirmDisabled={isSelf && !isPromoting}
      onConfirm={() => onConfirm(targetRole, note.trim())}
      onCancel={onCancel}
    >
      <div className="space-y-3">
        {isSelf && !isPromoting && (
          <AlertBanner tone="warning">You cannot remove operator access from your own account.</AlertBanner>
        )}
        <label className="block space-y-1.5">
          <span className="block text-sm font-semibold text-ink">Audit note (optional)</span>
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={2}
            maxLength={300}
            placeholder="Reason for this role change..."
            className="input-field !min-h-[72px] text-sm"
          />
        </label>
      </div>
    </ConfirmDialog>
  );
}

export function BankActionDialog(props: {
  open: boolean;
  action: BankActionKind;
  memberName: string;
  bankSummary: string;
  busy: boolean;
  onConfirm: (action: BankActionKind, note: string) => void;
  onCancel: () => void;
}) {
  if (!props.open) return null;
  return <BankActionDialogBody key={`${props.memberName}:${props.action}`} {...props} />;
}

function BankActionDialogBody({
  open,
  action,
  memberName,
  bankSummary,
  busy,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  action: BankActionKind;
  memberName: string;
  bankSummary: string;
  busy: boolean;
  onConfirm: (action: BankActionKind, note: string) => void;
  onCancel: () => void;
}) {
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);

  const meta =
    action === "reset"
      ? {
          title: "Reset Bank Details?",
          description: `This clears ${memberName}'s saved bank account (${bankSummary}) and marks verification as incomplete. Historical links remain recorded for review.`,
          confirmLabel: "Reset Bank Account",
          tone: "danger" as const,
        }
      : action === "verify"
        ? {
            title: "Mark Bank Verified?",
            description: `Marks ${memberName}'s bank account (${bankSummary}) as verified by an operator.`,
            confirmLabel: "Verify Bank Account",
            tone: "emerald" as const,
          }
        : {
            title: "Remove Bank Verification?",
            description: `Marks ${memberName}'s bank account (${bankSummary}) as unverified until checked again.`,
            confirmLabel: "Mark Unverified",
            tone: "gold" as const,
          };

  return (
    <ConfirmDialog
      open={open}
      title={meta.title}
      description={meta.description}
      confirmLabel={meta.confirmLabel}
      tone={meta.tone}
      busy={busy}
      onConfirm={() => {
        const trimmed = note.trim();
        if (action === "reset" && trimmed.length < 3) {
          setError("Please enter a brief reason (at least 3 characters) before resetting bank details.");
          return;
        }
        setError(null);
        onConfirm(action, trimmed);
      }}
      onCancel={onCancel}
    >
      <label className="block space-y-1.5">
        <span className="block text-sm font-semibold text-ink">
          Audit note {action === "reset" ? "(required, min 3 chars)" : "(optional)"}
        </span>
        <textarea
          value={note}
          onChange={(e) => {
            setNote(e.target.value);
            if (error) setError(null);
          }}
          rows={2}
          maxLength={300}
          placeholder="Document why this bank change was made..."
          className="input-field !min-h-[72px] text-sm"
        />
        {error && <span className="block text-xs font-semibold text-crimson">{error}</span>}
      </label>
    </ConfirmDialog>
  );
}

export function RevokeSessionsDialog({
  open,
  memberName,
  activeSessionCount,
  busy,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  memberName: string;
  activeSessionCount: number;
  busy: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <ConfirmDialog
      open={open}
      title="Sign Out All Devices?"
      description={`This signs ${memberName} out of ${activeSessionCount} active session${activeSessionCount === 1 ? "" : "s"}. They will need to sign in again with their phone number and password.`}
      confirmLabel="Sign Out Devices"
      tone="danger"
      busy={busy}
      onConfirm={onConfirm}
      onCancel={onCancel}
    />
  );
}

export function ProfileEditDialog(props: {
  open: boolean;
  initial: {
    cityState: string;
    stateOfResidence: string | null;
    directoryListed: boolean;
    physicalCardAddress: string | null;
  };
  isElder: boolean;
  busy: boolean;
  onConfirm: (values: ProfileEditValues) => void;
  onCancel: () => void;
}) {
  if (!props.open) return null;
  return (
    <ProfileEditDialogBody
      key={`${props.initial.cityState}:${props.initial.stateOfResidence ?? ""}:${props.initial.directoryListed}:${props.initial.physicalCardAddress ?? ""}`}
      {...props}
    />
  );
}

function ProfileEditDialogBody({
  open,
  initial,
  isElder,
  busy,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  initial: {
    cityState: string;
    stateOfResidence: string | null;
    directoryListed: boolean;
    physicalCardAddress: string | null;
  };
  isElder: boolean;
  busy: boolean;
  onConfirm: (values: ProfileEditValues) => void;
  onCancel: () => void;
}) {
  const [cityState, setCityState] = useState(initial.cityState);
  const [stateOfResidence, setStateOfResidence] = useState(initial.stateOfResidence ?? "");
  const [directoryListed, setDirectoryListed] = useState(initial.directoryListed);
  const [physicalCardAddress, setPhysicalCardAddress] = useState(initial.physicalCardAddress ?? "");
  const [note, setNote] = useState("");

  return (
    <ConfirmDialog
      open={open}
      title="Edit Member Profile Details"
      description="Updates safe operational fields only. Every change is logged to the operator audit trail."
      confirmLabel="Save Profile Changes"
      tone="emerald"
      busy={busy}
      onConfirm={() =>
        onConfirm({
          cityState: cityState.trim(),
          stateOfResidence: stateOfResidence.trim() || null,
          directoryListed,
          physicalCardAddress: physicalCardAddress.trim() || null,
          note: note.trim(),
        })
      }
      onCancel={onCancel}
    >
      <div className="space-y-3 max-h-[55vh] overflow-y-auto pr-0.5">
        <label className="block space-y-1">
          <span className="block text-sm font-semibold text-ink">City / Area</span>
          <input
            type="text"
            value={cityState}
            onChange={(e) => setCityState(e.target.value)}
            maxLength={100}
            className="input-field !min-h-[46px] text-sm"
            placeholder="e.g. Surulere, Lagos"
          />
        </label>

        <label className="block space-y-1">
          <span className="block text-sm font-semibold text-ink">State of Residence</span>
          <select
            value={stateOfResidence}
            onChange={(e) => setStateOfResidence(e.target.value)}
            className="input-field !min-h-[46px] text-sm"
          >
            <option value="">Not specified</option>
            {NIGERIAN_STATES.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>
        </label>

        <label className="flex items-start justify-between gap-3 rounded-xl bg-ivory border border-border-warm p-3.5 cursor-pointer">
          <span className="text-sm font-semibold text-ink leading-snug">
            Show in Member Shops Directory
          </span>
          <input
            type="checkbox"
            checked={directoryListed}
            onChange={(e) => setDirectoryListed(e.target.checked)}
            className="mt-0.5 h-5 w-5 accent-emerald-deep shrink-0"
          />
        </label>

        {isElder && (
          <label className="block space-y-1">
            <span className="block text-sm font-semibold text-ink">Physical Card Delivery Address</span>
            <textarea
              value={physicalCardAddress}
              onChange={(e) => setPhysicalCardAddress(e.target.value)}
              rows={2}
              maxLength={240}
              className="input-field !min-h-[72px] text-sm"
              placeholder="Street address for Elder card delivery..."
            />
          </label>
        )}

        <label className="block space-y-1">
          <span className="block text-sm font-semibold text-ink">Audit note (optional)</span>
          <input
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={240}
            className="input-field !min-h-[46px] text-sm"
            placeholder="Reason for update..."
          />
        </label>
      </div>
    </ConfirmDialog>
  );
}

export function DeleteNoteDialog({
  open,
  busy,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  busy: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <ConfirmDialog
      open={open}
      title="Delete Operator Note?"
      description="This removes the note from the member record. The deletion itself stays in the operator audit log."
      confirmLabel="Delete Note"
      tone="danger"
      busy={busy}
      onConfirm={onConfirm}
      onCancel={onCancel}
    />
  );
}

export function RejectPayoutDialog(props: {
  open: boolean;
  amountLabel: string;
  busy: boolean;
  onConfirm: (note: string) => void;
  onCancel: () => void;
}) {
  if (!props.open) return null;
  return <RejectPayoutDialogBody key={props.amountLabel} {...props} />;
}

function RejectPayoutDialogBody({
  open,
  amountLabel,
  busy,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  amountLabel: string;
  busy: boolean;
  onConfirm: (note: string) => void;
  onCancel: () => void;
}) {
  const [note, setNote] = useState("");

  return (
    <ConfirmDialog
      open={open}
      title={`Decline ${amountLabel}?`}
      description="The full amount will be returned to the member's withdrawable cash balance."
      confirmLabel="Decline & Return Cash"
      tone="danger"
      busy={busy}
      onConfirm={() => onConfirm(note.trim() || "Declined during operator review")}
      onCancel={onCancel}
    >
      <label className="block space-y-1.5">
        <span className="block text-sm font-semibold text-ink">Reason shown to member (optional)</span>
        <input
          type="text"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          maxLength={240}
          placeholder="Optional note..."
          className="input-field !min-h-[46px] text-sm"
        />
      </label>
    </ConfirmDialog>
  );
}
