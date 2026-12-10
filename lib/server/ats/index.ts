import { fetchAshby } from "./ashby";
import { fetchGreenhouse } from "./greenhouse";
import { fetchLever } from "./lever";
import { fetchSmartRecruiters } from "./smartrecruiters";
import { fetchWorkable } from "./workable";
import { fetchWorkday } from "./workday";
import type { AtsName, FetchContext, Posting } from "./types";

export const FETCHERS: Record<AtsName, (board: string, ctx?: FetchContext) => Promise<Posting[]>> = {
  greenhouse: fetchGreenhouse,
  lever: fetchLever,
  ashby: fetchAshby,
  workable: fetchWorkable,
  smartrecruiters: fetchSmartRecruiters,
  workday: fetchWorkday,
};

export { AtsError, type AtsName, type FetchContext, type Posting } from "./types";
