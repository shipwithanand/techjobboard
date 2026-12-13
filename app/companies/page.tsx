import type { Metadata } from "next";
import { CompanyDirectory } from "@/components/CompanyDirectory";
import { listCompanies } from "@/lib/server/company-pages";
import { siteUrl } from "@/lib/server/site";

// Rebuilt at most every 6 hours. The page is large (every company), so each rebuild costs
// many ISR write units; company counts move slowly.
export const revalidate = 21600;

export async function generateMetadata(): Promise<Metadata> {
  const list = await listCompanies();
  const title = `${list.length.toLocaleString("en-US")} tech companies hiring software engineers`;
  const description = `Browse ${list.length.toLocaleString("en-US")} companies with open software jobs in the US, from their own hiring sites. See open jobs, remote roles, pay and visa sponsorship for each company.`;
  const url = `${siteUrl()}/companies`;
  return { title: `${title} · TechJobBoard`, description, alternates: { canonical: url }, openGraph: { title, description, url, type: "website", siteName: "TechJobBoard" }, twitter: { title, description } };
}

export default async function CompaniesPage() {
  const list = await listCompanies();
  const jobs = list.reduce((n, c) => n + c.open, 0);
  return (
    <section className="view companies">
      <h1>Companies hiring</h1>
      <p className="c co-lede">
        {list.length.toLocaleString("en-US")} companies with {jobs.toLocaleString("en-US")} open software jobs, checked on their own hiring sites.
      </p>
      <CompanyDirectory companies={list} />
    </section>
  );
}
