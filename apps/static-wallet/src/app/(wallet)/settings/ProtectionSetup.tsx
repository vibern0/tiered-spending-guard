import { useState } from "react";
import { listError, type WalletRecord, type WalletState } from "../../../lib/model";
import { ApprovedRecipientEditor } from "./ApprovedRecipientEditor";

type ProtectionSetupProps = {
  record: WalletRecord;
  state?: WalletState | "preview";
  disabled: boolean;
  defaultRecipient?: string;
  enableProtection: (recipients: string[]) => Promise<void>;
};

export function ProtectionSetup({
  record,
  state,
  disabled,
  defaultRecipient,
  enableProtection,
}: ProtectionSetupProps) {
  const [draft, setDraft] = useState([defaultRecipient ?? ""]);
  const approved = record.recipients ?? draft;
  const ordinary = state === "ordinary";
  const recipientProblem = ordinary ? listError(approved, record.safe) : "";

  return (
    <>
      <ApprovedRecipientEditor
        recipients={approved}
        editable={ordinary && !record.recipients}
        disabled={disabled}
        problem={recipientProblem}
        onChange={setDraft}
      />
      <p className="small">
        A distinct secondary passkey is required. It is not another Safe owner. Separate credentials
        may still share a device or sync account. Losing either factor can block future access.
      </p>
      {ordinary && (
        <>
          <p className="small">
            Setup is sponsored. Approve each step with your passkey. Keep this Safe empty until
            protection is verified.
          </p>
          <button
            disabled={disabled || !!recipientProblem}
            onClick={() => void enableProtection(approved)}
          >
            {record.recipients
              ? "Continue enabling tiered spending"
              : "Enable protected USDC transfers"}
          </button>
        </>
      )}
      {state === "enabled" && (
        <div className="verified">✓ Both guard slots, signers, limits and Delay verified</div>
      )}
    </>
  );
}
