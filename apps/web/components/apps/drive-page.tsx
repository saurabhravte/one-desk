"use client";

import { useQuery } from "@tanstack/react-query";
import { Folder, MediaImage, Page, PageEdit, Presentation, Table2Columns } from "iconoir-react";
import { useState, type ComponentType, type SVGProps } from "react";
import { Button } from "~/components/ui/button";
import { APP_STALE_MS, type DriveFile } from "~/hooks/api/apps";
import { errorMessage } from "~/lib/error-message";
import { notify } from "~/lib/notify";
import { useTRPC, useTRPCClient } from "~/trpc/client";
import { AppFrame, OpenLink, QueryView, SearchBox, when } from "./shared";

const KIND: Record<
  DriveFile["kind"],
  { Icon: ComponentType<SVGProps<SVGSVGElement>>; label: string }
> = {
  doc: { Icon: PageEdit, label: "Document" },
  sheet: { Icon: Table2Columns, label: "Spreadsheet" },
  slides: { Icon: Presentation, label: "Slides" },
  pdf: { Icon: Page, label: "PDF" },
  folder: { Icon: Folder, label: "Folder" },
  image: { Icon: MediaImage, label: "Image" },
  file: { Icon: Page, label: "File" },
};

/** /app/apps/drive (T6.1): search your files and open them in Drive. Read only. */
export function DrivePage() {
  return (
    <AppFrame provider="google_drive">
      <DriveFiles />
    </AppFrame>
  );
}

function DriveFiles() {
  const trpc = useTRPC();
  const client = useTRPCClient();
  const [query, setQuery] = useState("");
  const files = useQuery({
    ...trpc.drive.list.queryOptions(query ? { query } : {}),
    staleTime: APP_STALE_MS,
  });
  // Further pages for the current search (reset when the search changes).
  const [more, setMore] = useState<{ query: string; items: DriveFile[]; next: string | null }>({
    query: "",
    items: [],
    next: null,
  });
  const [loadingMore, setLoadingMore] = useState(false);
  const extra = more.query === query ? more : { query, items: [], next: null };
  const next = extra.items.length ? extra.next : (files.data?.nextPageToken ?? null);

  const loadMore = async () => {
    if (!next) return;
    setLoadingMore(true);
    try {
      const page = await client.drive.list.query({ ...(query ? { query } : {}), pageToken: next });
      setMore({ query, items: [...extra.items, ...page.items], next: page.nextPageToken });
    } catch (error) {
      notify.error(errorMessage(error, "We couldn't load more files. Try again."));
    } finally {
      setLoadingMore(false);
    }
  };

  return (
    <section aria-label="Files" className="flex flex-col gap-4">
      <SearchBox label="Search files" placeholder="Search your files" onSearch={setQuery} />
      <QueryView
        query={files}
        isEmpty={(d) => d.items.length === 0}
        empty={query ? `No files match “${query}”.` : "Your Drive is empty."}
      >
        {(data) => (
          <>
            <ul className="bg-card divide-y rounded-xl border">
              {[...data.items, ...extra.items].map((file) => {
                const { Icon, label } = KIND[file.kind];
                return (
                  <li key={file.id} className="flex items-center gap-3 px-4 py-3">
                    <Icon aria-hidden className="text-muted-foreground shrink-0" />
                    <div className="min-w-0 flex-1">
                      <p className="text-label truncate">
                        <OpenLink href={file.url}>{file.name}</OpenLink>
                      </p>
                      <p className="text-meta text-muted-foreground">
                        {label}
                        {file.owner ? ` · ${file.owner}` : ""}
                        {file.modifiedAt ? ` · changed ${when(file.modifiedAt)}` : ""}
                      </p>
                    </div>
                  </li>
                );
              })}
            </ul>
            {next ? (
              <Button
                variant="outline"
                className="self-start"
                disabled={loadingMore}
                onClick={() => void loadMore()}
              >
                {loadingMore ? "Loading…" : "Show more files"}
              </Button>
            ) : null}
          </>
        )}
      </QueryView>
    </section>
  );
}
