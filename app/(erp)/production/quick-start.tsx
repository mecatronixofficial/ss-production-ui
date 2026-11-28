"use client";

import { useAuth } from "@/components/auth-provider";
import { useApiQuery } from "@/lib/use-api-query";
import { StartDialog, type StartFrom } from "./start-dialog";
import type { FabricFlow, FlowDirectory } from "./types";
import "./production.css";

const EMPTY_DIRECTORY: FlowDirectory = { dealers: [], mills: [], knittingMills: [], dyeingMills: [], compactingMills: [], yarnStocks: [], fabricStocks: [] };

/**
 * Production's "Start a process" window opened from another page: Machines (own-mill knitting only) or a warehouse's
 * stock (the next process for that yarn or fabric). It is the same start, so the batch shows on Production too.
 */
export function QuickStartDialog({ knittingOnly = false, initial, onClose, onStarted }: { knittingOnly?: boolean; initial?: StartFrom; onClose: () => void; onStarted: (flow: FabricFlow) => void }) {
  const { user } = useAuth();
  const directory = useApiQuery<FlowDirectory>("/production/fabric-flows/directory");
  // The Production page's own list (same path), so starting here refreshes it there as well.
  const list = useApiQuery<{ data: FabricFlow[] }>("/production/fabric-flows?view=list", { persist: user?.id });
  return (
    <StartDialog
      knittingOnly={knittingOnly}
      initial={initial}
      directory={directory.data ?? EMPTY_DIRECTORY}
      flows={list.data?.data ?? []}
      onClose={onClose}
      onStarted={(flow) => {
        void list.reload();
        onStarted(flow);
      }}
    />
  );
}
