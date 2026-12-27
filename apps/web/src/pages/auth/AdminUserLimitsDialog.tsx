import { Trans, useLingui } from "@lingui/react/macro";
import type { AdminUser, ComputerNetwork } from "@rakazo/contracts";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  Input,
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
  toast,
} from "@rakazo/ui-web";
import { useId, useState } from "react";
import { useIdentityConfirmation } from "../../components/account/ConfirmIdentityDialog";
import { Notice } from "../../components/Notice";
import { useSave, useSpaceQueries } from "../../lib/query/query";
import { errorText } from "../../lib/query/user-error";

export function AdminUserLimitsDialog({ user, onClose }: { user: AdminUser; onClose: () => void }) {
  const { t, i18n } = useLingui();
  const queries = useSpaceQueries();
  const { withIdentityConfirmation, identityDialog } = useIdentityConfirmation();
  const [tokens, setTokens] = useState(user.limits.dailyTokenLimit?.toString() ?? "");
  const [network, setNetwork] = useState<ComputerNetwork>(user.limits.computerNetwork);
  const [unchanged, setUnchanged] = useState(0);
  const tokensId = useId();
  const networkId = useId();
  const networks: { value: ComputerNetwork; label: string }[] = [
    { value: "open", label: t`Allowed` },
    { value: "isolated", label: t`Public internet only` },
    { value: "offline", label: t`Blocked` },
  ];
  const save = useSave({
    save: (_input: undefined, rpc) =>
      withIdentityConfirmation(() =>
        rpc.adminUsers.setLimits({
          userId: user.id,
          dailyTokenLimit: tokens ? Number(tokens) : null,
          computerNetwork: network,
        }),
      ),
    stale: [queries.adminUsers.list.key()],
    onSaved: (result) => {
      if (result.pending > 0) {
        setUnchanged(result.pending);
        return;
      }
      toast.success(t`Saved`);
      onClose();
    },
  });
  const used = i18n.number(user.limits.tokensToday);
  return (
    <>
      <Dialog
        open
        onOpenChange={(open) => {
          if (!open && !save.pending) onClose();
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              <Trans>Usage and network limits</Trans>
            </DialogTitle>
            <DialogDescription className="break-all">{user.email}</DialogDescription>
          </DialogHeader>
          <form
            className="space-y-4"
            onSubmit={(event) => {
              event.preventDefault();
              save.run(undefined);
            }}
          >
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor={tokensId}>
                  <Trans>Tokens per day</Trans>
                </FieldLabel>
                <Input
                  id={tokensId}
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={1_000_000_000_000}
                  step={1}
                  placeholder={t`Unlimited`}
                  value={tokens}
                  onChange={(event) => setTokens(event.target.value)}
                />
                <FieldDescription>
                  <Trans>{used} used today. Resets at 00:00 Bangkok time.</Trans>
                </FieldDescription>
              </Field>
              <Field>
                <FieldLabel htmlFor={networkId}>
                  <Trans>Internet access for bot computers</Trans>
                </FieldLabel>
                <Select
                  value={network}
                  onValueChange={(value) => setNetwork(value as ComputerNetwork)}
                  items={networks}
                >
                  <SelectTrigger id={networkId} disabled={save.pending}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent alignItemWithTrigger={false} align="start">
                    <SelectGroup>
                      {networks.map((option) => (
                        <SelectItem key={option.value} value={option.value}>
                          {option.label}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
              </Field>
            </FieldGroup>
            {save.error ? (
              <Notice tone="error">{errorText(save.error, t`Could not save the limits`)}</Notice>
            ) : unchanged > 0 ? (
              <Notice tone="error">
                <Trans>
                  Saved, but a running computer could not be changed yet. Save again to retry.
                </Trans>
              </Notice>
            ) : null}
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={onClose} disabled={save.pending}>
                <Trans>Cancel</Trans>
              </Button>
              <Button type="submit" disabled={save.pending}>
                <Trans>Save</Trans>
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      {identityDialog}
    </>
  );
}
