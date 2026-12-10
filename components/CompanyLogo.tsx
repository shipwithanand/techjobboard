"use client";

import { useState } from "react";
import type { Company } from "@/lib/types";

/** The company's icon from its website; the first letter on its color when there is none. */
export function CompanyLogo({ company, big }: { company: Company; big?: boolean }) {
  const [failed, setFailed] = useState(false);
  const cls = `lg ${big ? "big" : ""}`;
  if (company.domain && !failed) {
    return (
      <div className={`${cls} img`} aria-hidden="true">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={`/api/logo?d=${encodeURIComponent(company.domain)}`} alt="" loading="lazy" onError={() => setFailed(true)} />
      </div>
    );
  }
  return (
    <div className={cls} style={{ background: company.color }} aria-hidden="true">
      {company.name[0]}
    </div>
  );
}
