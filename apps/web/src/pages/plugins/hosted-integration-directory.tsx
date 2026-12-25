import { Trans, useLingui } from "@lingui/react/macro";
import { readBoundedJsonResponse } from "@rakazo/core";
import { Button, SectionHeading } from "@rakazo/ui-web";
import { useQuery } from "@tanstack/react-query";
import { ArrowUpRight } from "lucide-react";
import { useState } from "react";
import { z } from "zod";

const SITE = "https://rakazo.com/integrations/";
const INDEX = "/feej-integration-directory-v1.json";
const PAGE_SIZE = 12;
const directorySchema = z
  .array(
    z.object({
      slug: z.string().regex(/^[a-z0-9_][a-z0-9_-]{0,119}$/),
      name: z.string().min(1).max(150),
      auth: z.enum(["key", "oauth", "none"]),
    }),
  )
  .max(3000);

/** Discovery only. Published hosted app metadata is not an installable local connector. */
export function HostedIntegrationDirectory({ query }: { query: string }) {
  const [open, setOpen] = useState(false);
  return (
    <section className="mt-8" aria-label="Rakazo directory">
      <Button
        type="button"
        size="sm"
        variant="outline"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <Trans>Rakazo directory</Trans>
      </Button>
      {open ? <DirectoryResults key={query} query={query} /> : null}
    </section>
  );
}

function DirectoryResults({ query }: { query: string }) {
  const { t } = useLingui();
  const [limit, setLimit] = useState(PAGE_SIZE);
  const read = useQuery({
    queryKey: [INDEX],
    queryFn: async ({ signal }) => {
      const response = await fetch(INDEX, { signal });
      if (!response.ok) throw new Error("Hosted integration directory unavailable");
      return directorySchema.parse(await readBoundedJsonResponse(response, 512 * 1024, signal));
    },
    staleTime: 60 * 60_000,
    retry: false,
  });
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const matches =
    read.data?.filter(({ name, slug }) =>
      terms.every((term) => name.toLowerCase().includes(term) || slug.includes(term)),
    ) ?? [];
  return (
    <>
      <p className="my-3 text-body-sm text-muted-foreground">
        <Trans>Hosted app listings. Setup and availability on FeeJ depend on the connector.</Trans>
      </p>
      {read.isPending ? (
        <p role="status">
          <Trans>Loading…</Trans>
        </p>
      ) : null}
      {read.isError || (!read.isPending && matches.length === 0) ? (
        <a className="text-body-sm underline" href={SITE} target="_blank" rel="noreferrer">
          <Trans>Browse the full directory on Rakazo</Trans>
        </a>
      ) : null}
      {matches.length ? (
        <>
          <SectionHeading as="h3" className="mb-2">
            <Trans>Hosted apps</Trans>
          </SectionHeading>
          <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {matches.slice(0, limit).map(({ slug, name, auth }) => (
              <li key={slug} className="min-w-0">
                <a
                  className="flex min-w-0 items-center gap-2 rounded-xl border border-border px-3 py-2 text-body hover:bg-muted"
                  href={`${SITE}${slug}/`}
                  target="_blank"
                  rel="noreferrer"
                >
                  <span className="min-w-0 flex-1 truncate">{name}</span>
                  {auth !== "none" ? (
                    <span className="shrink-0 text-body-sm text-muted-foreground">
                      {auth === "oauth" ? t`Sign-in` : t`API key`}
                    </span>
                  ) : null}
                  <ArrowUpRight size={14} className="shrink-0" aria-hidden="true" />
                </a>
              </li>
            ))}
          </ul>
          {limit < matches.length ? (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              className="mt-3"
              onClick={() => setLimit(limit + PAGE_SIZE)}
            >
              <Trans>Show more</Trans>
            </Button>
          ) : null}
        </>
      ) : null}
    </>
  );
}
