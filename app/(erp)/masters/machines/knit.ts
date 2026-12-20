import type { Shift } from "./types";

export { SHIFT_HOURS, SHIFT_LABEL, addDays, currentShift, type Shift } from "./types";

/** A machine's state on the floor. */
export type FloorStatus = "RUNNING" | "PAUSED" | "IDLE" | "MAINTENANCE" | "BREAKDOWN" | "DISABLED";

/** Why a machine stopped: the first four only pause it on its job; DONE ends its part. */
export type StopReason = "MAINTENANCE" | "BREAKDOWN" | "POWER" | "OTHER" | "DONE";
export const STOP_TEXT: Record<StopReason, string> = { MAINTENANCE: "Maintenance", BREAKDOWN: "Breakdown", POWER: "Electric off", OTHER: "Stopped", DONE: "Finished" };

export type BoardMachine = {
  id: string;
  code: string;
  name: string;
  type: string | null;
  dia?: string | null;
  gauge?: string | null;
  manufacturer: string | null;
  ratePerKg: number | null;
  /** The yarn it is normally loaded with (KG): a new job starts it with this much. */
  capacityKg?: number | null;
  status: FloorStatus;
  /** Paused on its job: why. */
  stopReason?: StopReason | null;
  stopNote?: string | null;
  job: { id: string; jobNo: string; fabricName: string; dia: string | null; gauge: string | null; gsm: string | null; loopLength?: string | null; colour: string | null; startDate: string; yarnKg: number; jobFabricKg: number; machineCount: number } | null;
  /** This machine's fabric on its job so far. */
  fabricKg: number;
  rolls: number;
  /** The yarn loaded on it for its job, and what is not knitted yet (null: the job's yarn is not split by machine). */
  yarnKg?: number | null;
  yarnLeftKg?: number | null;
  yarnReturnKg?: number | null;
  lastDate: string | null;
  todayDayKg: number;
  todayNightKg: number;
};

/**
 * One machine's run on a job: start shift to stop shift (or now), its fabric (the final weight entered at the stop, or
 * its shift entries) and averages. With `estimated`, part of it was only weighed at the stop and is spread evenly
 * over the Day and Night shifts it ran.
 */
export type JobMachine = {
  id: string;
  code: string;
  name: string;
  /** The fabric this machine knits on the job: each machine on a job can knit its own. */
  fabricName: string;
  dia: string | null;
  gauge: string | null;
  gsm: string | null;
  loopLength: string | null;
  running: boolean;
  stopped: boolean;
  /** Stopped for maintenance, a breakdown, electric off or another reason: still on the job, to run again. */
  paused?: boolean;
  stopReason?: StopReason | null;
  stopNote?: string | null;
  fabricKg: number;
  rolls: number;
  enteredKg: number;
  /** Of `enteredKg`, the Day shift entries. */
  enteredDayKg: number;
  finalKg: number | null;
  dayKg: number;
  nightKg: number;
  lastDate: string | null;
  startDate: string;
  startShift: Shift;
  stopDate: string | null;
  stopShift: Shift | null;
  shifts: number;
  days: number;
  dayShifts: number;
  nightShifts: number;
  avgPerDayKg: number;
  avgDayShiftKg: number | null;
  avgNightShiftKg: number | null;
  estimated: boolean;
  /**
   * The yarn loaded on this machine; what is still on it (estimated: loaded − fabric − returned; 0 once finished);
   * the balance it gave back to the store; and its actual waste once finished. Null on machines not loaded.
   */
  yarnKg?: number | null;
  yarnLeftKg?: number | null;
  yarnReturnKg?: number | null;
  yarnWasteKg?: number | null;
};
export type JobEntry = { id: string; date: string; shift: Shift; machineId: string; machineCode: string; fabricKg: number; rolls: number };

export type KnitJob = {
  id: string;
  jobNo: string;
  status: "RUNNING" | "COMPLETED";
  fabricName: string;
  dia: string | null;
  gauge: string | null;
  gsm: string | null;
  loopLength: string | null;
  colour: string | null;
  notes: string | null;
  startDate: string;
  startShift: Shift;
  completedAt: string | null;
  /** Stock moves with every fabric entry: fabric into the grey fabric store, the same KG of yarn out of the yarn store. */
  liveStock?: boolean;
  /** Each machine was loaded with its own yarn: all of it left the yarn store at the start. */
  yarnLoaded?: boolean;
  yarnKg: number;
  fabricKg: number;
  rolls: number;
  yarnReturnKg: number | null;
  /** Yarn given − fabric − yarn returned: the waste, once completed. */
  lossKg: number;
  lossPct: number;
  /** Yarn given and not knitted yet: still at the machines. */
  yarnLeftKg: number;
  /** Balance yarn back in the store from machines that finished their part (loaded jobs). */
  yarnBackKg?: number | null;
  yarns: Array<{ itemId: string; code: string; name: string; unit: string; weightKg: number; count: number }>;
  machines: JobMachine[];
  entries: JobEntry[];
  issueChallanId: string | null;
  fabricChallanId: string | null;
  returnChallanId: string | null;
  /** Only on a single job (`GET /knit/jobs/:id`). */
  issueChallanNo?: string | null;
  fabricChallanNo?: string | null;
  returnChallanNo?: string | null;
  fabricCode?: string | null;
};

/** Yarn the company holds: physically in the warehouse, estimated at the machines, and the two together. */
export type YarnStock = { warehouseKg: number; atMachinesKg: number; totalKg: number };

export type Board = { date: string; machines: BoardMachine[]; jobs: KnitJob[]; yarnStock?: YarnStock; today: { dayKg: number; nightKg: number; rolls: number } };

export type ReportEntry = { id: string; date: string; shift: Shift; fabricKg: number; rolls: number; machine: { id: string; code: string; name: string }; job: { id: string; jobNo: string; fabricName: string } };

export const STATUS_TEXT: Record<FloorStatus, string> = { RUNNING: "Running", PAUSED: "Paused", IDLE: "Idle", MAINTENANCE: "Maintenance", BREAKDOWN: "Breakdown", DISABLED: "Disabled" };

/** "DIA 30 · GG 24 · 180 GSM · LL 2.8 · RED" */
export const specText = (j: { dia?: string | null; gauge?: string | null; gsm?: string | null; loopLength?: string | null; colour?: string | null }) =>
  [j.dia && `DIA ${j.dia}`, j.gauge && `GG ${j.gauge}`, j.gsm && `${j.gsm} GSM`, j.loopLength && `LL ${j.loopLength}`, j.colour].filter(Boolean).join(" · ");

export const machineHref = (id: string) => `/masters/machines/${id}`;
export const jobHref = (id: string) => `/masters/machines?job=${id}`;
export const round3 = (n: number) => Math.round(n * 1000) / 1000;

/** `/knit/yarn-out`: yarn out at knitting on running jobs. */
export type YarnOut = {
  yarnKg: number;
  fabricKg: number;
  yarnLeftKg: number;
  jobs: Array<{ id: string; jobNo: string; fabricName: string; startDate: string; yarns: KnitJob["yarns"]; machines: Array<{ code: string; running: boolean; fabricKg: number }>; yarnKg: number; fabricKg: number; yarnLeftKg: number }>;
};

/** "3 days", "2.5 days", "1 shift". */
export const runText = (m: { shifts: number; days: number }) => (m.shifts < 2 ? `${m.shifts} shift` : `${m.days} day${m.days === 1 ? "" : "s"}`);
