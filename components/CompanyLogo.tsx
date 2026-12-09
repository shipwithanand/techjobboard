import type { Company } from "@/lib/types";

export function CompanyLogo({ company, big }: { company: Company; big?: boolean }) {
  return (
    <div className={`lg ${big ? "big" : ""}`} style={{ background: company.color }} aria-hidden="true">
      {company.name[0]}
    </div>
  );
}
