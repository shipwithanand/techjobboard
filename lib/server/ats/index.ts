import { fetchAmazon } from "./amazon";
import { fetchAshby } from "./ashby";
import { fetchBamboohr } from "./bamboohr";
import { fetchCareersite } from "./careersite";
import { fetchJobvite } from "./jobvite";
import { fetchOracle } from "./oracle";
import { fetchEightfold } from "./eightfold";
import { fetchGem } from "./gem";
import { fetchIcims } from "./icims";
import { fetchGreenhouse } from "./greenhouse";
import { fetchLever } from "./lever";
import { fetchRecruitee } from "./recruitee";
import { fetchRippling } from "./rippling";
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
  gem: fetchGem,
  rippling: fetchRippling,
  recruitee: fetchRecruitee,
  icims: fetchIcims,
  eightfold: fetchEightfold,
  amazon: () => fetchAmazon(),
  oracle: fetchOracle,
  bamboohr: fetchBamboohr,
  jobvite: fetchJobvite,
  careersite: fetchCareersite,
};

export { AtsError, type AtsName, type FetchContext, type Posting } from "./types";
