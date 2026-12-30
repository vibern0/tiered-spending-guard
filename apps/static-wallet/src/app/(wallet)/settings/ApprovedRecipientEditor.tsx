function ApprovedRecipientRow({
  address,
  index,
  editable,
  disabled,
  onEdit,
  onRemove,
}: {
  address: string;
  index: number;
  editable: boolean;
  disabled: boolean;
  onEdit: (address: string) => void;
  onRemove: () => void;
}) {
  return (
    <div>
      <label>
        Approved USDC recipient{index ? " " + (index + 1) : ""}
        <input
          required
          placeholder="0x…"
          aria-describedby="recipient-help recipient-feedback"
          value={address}
          readOnly={disabled || !editable}
          onChange={(event) => onEdit(event.target.value.trim())}
        />
      </label>
      {index > 0 && editable && (
        <button className="text" disabled={disabled} onClick={onRemove}>
          Remove recipient {index + 1}
        </button>
      )}
    </div>
  );
}

export function ApprovedRecipientEditor({
  recipients,
  editable,
  disabled,
  problem,
  onChange,
}: {
  recipients: string[];
  editable: boolean;
  disabled: boolean;
  problem: string;
  onChange: (recipients: string[]) => void;
}) {
  return (
    <>
      {recipients.map((address, index) => (
        <ApprovedRecipientRow
          key={index}
          address={address}
          index={index}
          editable={editable}
          disabled={disabled}
          onEdit={(address) =>
            onChange(recipients.map((item, position) => (position === index ? address : item)))
          }
          onRemove={() => onChange(recipients.filter((_, position) => index !== position))}
        />
      ))}
      {editable && (
        <button className="text" disabled={disabled} onClick={() => onChange([...recipients, ""])}>
          Add recipient
        </button>
      )}
      <p className="small" id="recipient-help">
        Instant sends can go to any valid address except this Safe. Delayed withdrawals require 24
        hours of approval on this list. Setup locks the list. Use test addresses you control.
      </p>
      <div id="recipient-feedback" aria-live="polite">
        {problem && <p className="small">{problem}</p>}
      </div>
    </>
  );
}
