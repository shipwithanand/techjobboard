import { fetchAshby } from "./ashby";
import { fetchGreenhouse } from "./greenhouse";
import { fetchLever } from "./lever";
import type { AtsName, Posting } from "./types";

export const FETCHERS: Record<AtsName, (board: string) => Promise<Posting[]>> = {
  greenhouse: fetchGreenhouse,
  lever: fetchLever,
  ashby: fetchAshby,
};

export { AtsError, type AtsName, type Posting } from "./types";
