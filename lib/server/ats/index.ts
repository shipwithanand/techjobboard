import { fetchAshby } from "./ashby";
import { fetchGreenhouse } from "./greenhouse";
import { fetchLever } from "./lever";
import { fetchSmartRecruiters } from "./smartrecruiters";
import { fetchWorkable } from "./workable";
import type { AtsName, Posting } from "./types";

export const FETCHERS: Record<AtsName, (board: string) => Promise<Posting[]>> = {
  greenhouse: fetchGreenhouse,
  lever: fetchLever,
  ashby: fetchAshby,
  workable: fetchWorkable,
  smartrecruiters: fetchSmartRecruiters,
};

export { AtsError, type AtsName, type Posting } from "./types";
