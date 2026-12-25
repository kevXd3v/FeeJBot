import { Trans, useLingui } from "@lingui/react/macro";
import type { AdminUser, AdminUserSetupLink } from "@rakazo/contracts";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  FieldGroup,
  FieldLabel,
  Input,
  toast,
} from "@rakazo/ui-web";
import { useId, useState } from "react";
import { useIdentityConfirmation } from "../../components/account/ConfirmIdentityDialog";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { useCopyText } from "../../lib/copy-text";
import { useSave, useSpaceQueries } from "../../lib/query/query";
import { errorText } from "../../lib/query/user-error";

export type UserOperation =
  | { kind: "create" }
  | { kind: "link" | "deactivate" | "reactivate" | "revoke" | "remove"; user: AdminUser };

type UserChange =
  | { kind: "create"; name: string; email: string }
  | { kind: "link" | "deactivate" | "reactivate" | "revoke"; userId: string }
  | { kind: "remove"; userId: string; confirmEmail: string };

export function AdminUserOperationDialog({
  operation,
  onClose,
}: {
  operation: UserOperation;
  onClose: () => void;
}) {
  const { t } = useLingui();
  const queries = useSpaceQueries();
  const { withIdentityConfirmation, identityDialog } = useIdentityConfirmation();
  const [link, setLink] = useState<AdminUserSetupLink | null>(null);
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const emailId = useId();
  const nameId = useId();
  const change = useSave({
    save: (input: UserChange, rpc) =>
      withIdentityConfirmation(async () => {
        switch (input.kind) {
          case "create":
            return rpc.adminUsers.create({ name: input.name, email: input.email });
          case "link":
            return rpc.adminUsers.issuePasswordLink({ userId: input.userId });
          case "revoke":
            await rpc.adminUsers.revokeSessions({ userId: input.userId });
            break;
          case "remove":
            await rpc.adminUsers.remove({ userId: input.userId, confirmEmail: input.confirmEmail });
            break;
          case "deactivate":
          case "reactivate":
            await rpc.adminUsers.setActive({
              userId: input.userId,
              active: input.kind === "reactivate",
            });
            break;
        }
        return null;
      }),
    stale: [queries.adminUsers.list.key()],
    onSaved: (result) => {
      if (result) {
        setLink(result);
      } else {
        toast.success(t`Saved`);
        onClose();
      }
    },
  });
  const error = change.error ? errorText(change.error, t`Could not update the account`) : null;
  const descriptions = {
    link: t`Previously issued setup links will stop working. Open sessions end when this link is used.`,
    deactivate: t`Sign-in stops, sessions end, and the user leaves spaces they do not own.`,
    reactivate: t`The user can sign in again. Previous space memberships are not restored.`,
    revoke: t`Ends current sign-ins on all devices. The user can sign in again.`,
    remove: t`This permanently deletes the account and its personal data. Type the email to confirm.`,
  };
  const labels = {
    link: t`Issue password link`,
    deactivate: t`Deactivate`,
    reactivate: t`Reactivate`,
    revoke: t`Sign out all sessions`,
    remove: t`Delete permanently`,
  };

  if (link) return <PasswordLinkDialog link={link} onClose={onClose} />;

  return (
    <>
      {operation.kind === "create" ? (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open && !change.pending) onClose();
          }}
        >
          <DialogContent>
            <DialogHeader>
              <DialogTitle>
                <Trans>Add user</Trans>
              </DialogTitle>
              <DialogDescription>
                <Trans>
                  Use an address you have verified. Share the setup link privately with that person.
                </Trans>
              </DialogDescription>
            </DialogHeader>
            <form
              className="space-y-4"
              onSubmit={(event) => {
                event.preventDefault();
                if (name.trim() && email.trim()) change.run({ kind: "create", name, email });
              }}
            >
              <FieldGroup>
                <Field>
                  <FieldLabel htmlFor={nameId}>
                    <Trans>Name</Trans>
                  </FieldLabel>
                  <Input
                    id={nameId}
                    value={name}
                    maxLength={100}
                    required
                    onChange={(event) => setName(event.target.value)}
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor={emailId}>
                    <Trans>Email</Trans>
                  </FieldLabel>
                  <Input
                    id={emailId}
                    type="email"
                    value={email}
                    maxLength={254}
                    required
                    onChange={(event) => setEmail(event.target.value)}
                  />
                </Field>
              </FieldGroup>
              {error ? (
                <p className="text-body text-destructive" role="alert">
                  {error}
                </p>
              ) : null}
              <DialogFooter>
                <Button type="button" variant="ghost" onClick={onClose} disabled={change.pending}>
                  <Trans>Cancel</Trans>
                </Button>
                <Button type="submit" disabled={change.pending || !name.trim() || !email.trim()}>
                  <Trans>Create account</Trans>
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      ) : (
        <ConfirmDialog
          title={labels[operation.kind]}
          description={descriptions[operation.kind]}
          confirmLabel={labels[operation.kind]}
          variant={
            operation.kind === "deactivate" || operation.kind === "remove"
              ? "destructive"
              : "default"
          }
          onCancel={onClose}
          busy={change.pending}
          error={error}
          confirmDisabled={
            operation.kind === "remove" &&
            email.trim().toLowerCase() !== operation.user.email.toLowerCase()
          }
          onConfirm={() => {
            const userId = operation.user.id;
            change.run(
              operation.kind === "remove"
                ? { kind: "remove", userId, confirmEmail: email }
                : { kind: operation.kind, userId },
            );
          }}
        >
          <p className="break-all text-body font-medium">{operation.user.email}</p>
          {operation.kind === "remove" ? (
            <Field>
              <FieldLabel htmlFor={emailId}>
                <Trans>Confirm email</Trans>
              </FieldLabel>
              <Input
                id={emailId}
                type="email"
                value={email}
                maxLength={254}
                onChange={(event) => setEmail(event.target.value)}
              />
            </Field>
          ) : null}
        </ConfirmDialog>
      )}
      {identityDialog}
    </>
  );
}

function PasswordLinkDialog({ link, onClose }: { link: AdminUserSetupLink; onClose: () => void }) {
  const { t } = useLingui();
  const inputId = useId();
  const [copied, copy] = useCopyText();
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            <Trans>Password setup link</Trans>
          </DialogTitle>
          <DialogDescription>
            <Trans>
              Share this link privately with the user. It can be used once and expires after 30
              minutes.
            </Trans>
          </DialogDescription>
        </DialogHeader>
        <Field>
          <FieldLabel htmlFor={inputId}>
            <Trans>Setup link</Trans>
          </FieldLabel>
          <Input
            id={inputId}
            value={link.url}
            readOnly
            onFocus={(event) => event.target.select()}
          />
        </Field>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            <Trans>Done</Trans>
          </Button>
          <Button onClick={() => void copy(link.url)}>{copied ? t`Copied` : t`Copy link`}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
