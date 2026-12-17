// ONE-OFF, READ-ONLY: numbers for the December 2026 "Tech Hiring Pulse" report.
// Every query runs inside a READ ONLY transaction, so the database refuses any write.
// Prints one JSON block between PULSE_JSON_START / PULSE_JSON_END markers.
import postgres from "postgres";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL missing");
const sql = postgres(url, { prepare: false, max: 1, idle_timeout: 5 });

// Open, non-duplicate, tech jobs at active companies: what the site shows.
const LIVE = `j.closed_at is null and j.duplicate_of is null and not j.ai_not_tech and c.active`;
// Every posting we know about (open or closed in the last 14 days), no duplicates.
const ANY = `j.duplicate_of is null and not j.ai_not_tech`;
const MID = `((coalesce(j.pay_min, j.pay_max) + coalesce(j.pay_max, j.pay_min)) / 2.0)`;
const PAY_OK = `coalesce(j.pay_min, j.pay_max) between 30 and 1500 and coalesce(j.pay_max, j.pay_min) between 30 and 1500`;

async function main() {
  const out: Record<string, unknown> = {};
  await sql.begin("read only", async (tx) => {
    const q = (name: string, text: string) => tx.unsafe(text).then((rows) => { out[name] = rows; });
    await q("now", `select now() as now, current_setting('transaction_read_only') as read_only`);
    await q("totals", `select count(*)::int open_jobs, count(distinct j.company_id)::int companies,
        count(*) filter (where ${PAY_OK})::int with_pay,
        count(*) filter (where j.posted_at >= '2026-12-01')::int posted_in_dec,
        min(c.created_at) as first_company_added
      from jobs j join companies c on c.id = j.company_id where ${LIVE}`);
    await q("companies_by_created", `select date_trunc('day', created_at)::date d, count(*)::int n from companies where active group by 1 order by 1`);
    await q("top_companies_open", `select c.name, count(*)::int n, count(*) filter (where j.setting='Remote')::int remote,
        percentile_cont(0.5) within group (order by ${MID}) filter (where ${PAY_OK}) as med_pay
      from jobs j join companies c on c.id = j.company_id where ${LIVE} group by c.name order by n desc limit 30`);
    await q("top_companies_dec", `select c.name, count(*)::int n from jobs j join companies c on c.id = j.company_id
      where ${ANY} and j.posted_at >= '2026-12-01' group by c.name order by n desc limit 30`);
    await q("family", `select j.family, count(*)::int n,
        count(*) filter (where j.setting='Remote')::int remote,
        count(*) filter (where ${PAY_OK})::int paid,
        percentile_cont(0.5) within group (order by ${MID}) filter (where ${PAY_OK}) as med_pay,
        percentile_cont(0.25) within group (order by ${MID}) filter (where ${PAY_OK}) as p25,
        percentile_cont(0.75) within group (order by ${MID}) filter (where ${PAY_OK}) as p75
      from jobs j join companies c on c.id = j.company_id where ${LIVE} group by 1 order by n desc`);
    await q("level", `select j.level, count(*)::int n, count(*) filter (where j.setting='Remote')::int remote,
        count(*) filter (where ${PAY_OK})::int paid,
        percentile_cont(0.5) within group (order by ${MID}) filter (where ${PAY_OK}) as med_pay
      from jobs j join companies c on c.id = j.company_id where ${LIVE} group by 1 order by n desc`);
    await q("family_level_pay", `select j.family, j.level, count(*)::int paid,
        percentile_cont(0.5) within group (order by ${MID}) as med_pay
      from jobs j join companies c on c.id = j.company_id where ${LIVE} and ${PAY_OK} group by 1,2 having count(*) >= 30 order by 1,2`);
    await q("setting", `select j.setting, count(*)::int n, percentile_cont(0.5) within group (order by ${MID}) filter (where ${PAY_OK}) as med_pay
      from jobs j join companies c on c.id = j.company_id where ${LIVE} group by 1`);
    await q("setting_by_posted_month", `select to_char(date_trunc('month', j.posted_at), 'YYYY-MM') m, count(*)::int n,
        count(*) filter (where j.setting='Remote')::int remote, count(*) filter (where j.setting='Hybrid')::int hybrid
      from jobs j join companies c on c.id = j.company_id where ${LIVE} and j.posted_at >= '2026-06-01' group by 1 order by 1`);
    await q("states", `select s, count(*)::int n, count(*) filter (where ${PAY_OK})::int paid,
        percentile_cont(0.5) within group (order by ${MID}) filter (where ${PAY_OK}) as med_pay
      from jobs j join companies c on c.id = j.company_id, unnest(j.us_states) s where ${LIVE} group by 1 order by n desc limit 25`);
    await q("cities", `select loc, count(*)::int n, count(*) filter (where ${PAY_OK})::int paid,
        percentile_cont(0.5) within group (order by ${MID}) filter (where ${PAY_OK}) as med_pay,
        count(*) filter (where j.setting='Hybrid')::int hybrid
      from jobs j join companies c on c.id = j.company_id, unnest(j.locations) loc where ${LIVE} group by 1 order by n desc limit 60`);
    await q("skills", `select s, count(*)::int n from jobs j join companies c on c.id = j.company_id, unnest(j.skills) s
      where ${LIVE} group by 1 order by n desc limit 40`);
    await q("skills_dec_vs_all", `select s, count(*) filter (where j.posted_at >= '2026-12-01')::int dec_n, count(*)::int all_n
      from jobs j join companies c on c.id = j.company_id, unnest(j.skills) s where ${LIVE} group by 1 order by all_n desc limit 40`);
    await q("visa", `select coalesce(j.visa_sponsorship, 'unsaid') v, count(*)::int n
      from jobs j join companies c on c.id = j.company_id where ${LIVE} group by 1`);
    await q("employment_type", `select coalesce(j.employment_type, 'unsaid') t, count(*)::int n
      from jobs j join companies c on c.id = j.company_id where ${LIVE} group by 1 order by n desc`);
    await q("clearance", `select j.clearance_required, count(*)::int n from jobs j join companies c on c.id = j.company_id where ${LIVE} group by 1`);
    await q("age", `select case when j.posted_at >= now() - interval '7 days' then 'a_0-7'
        when j.posted_at >= now() - interval '30 days' then 'b_8-30'
        when j.posted_at >= now() - interval '60 days' then 'c_31-60'
        when j.posted_at >= now() - interval '90 days' then 'd_61-90'
        when j.posted_at >= now() - interval '180 days' then 'e_91-180' else 'f_180+' end b, count(*)::int n
      from jobs j join companies c on c.id = j.company_id where ${LIVE} group by 1 order by 1`);
    // Postings by the employer's posted date, per week. Cohort = companies we tracked by Dec 10,
    // so the trend isn't just us adding companies.
    await q("weekly_all", `select to_char(date_trunc('week', j.posted_at), 'YYYY-MM-DD') wk, count(*)::int n,
        count(*) filter (where j.closed_at is not null)::int closed
      from jobs j where ${ANY} and j.posted_at >= '2026-10-26' group by 1 order by 1`);
    await q("weekly_cohort", `select to_char(date_trunc('week', j.posted_at), 'YYYY-MM-DD') wk, count(*)::int n,
        count(*) filter (where j.setting='Remote')::int remote
      from jobs j join companies c on c.id = j.company_id
      where ${ANY} and c.created_at < '2026-12-11' and j.posted_at >= '2026-10-26' group by 1 order by 1`);
    await q("cohort_size", `select count(*)::int companies from companies where created_at < '2026-12-11' and active`);
    await q("daily_cohort_dec", `select j.posted_at::date d, extract(isodow from j.posted_at)::int dow, count(*)::int n
      from jobs j join companies c on c.id = j.company_id where ${ANY} and c.created_at < '2026-12-11' and j.posted_at >= '2026-12-01' group by 1,2 order by 1`);
    await q("dow_cohort", `select extract(isodow from j.posted_at)::int dow, count(*)::int n
      from jobs j join companies c on c.id = j.company_id where ${ANY} and c.created_at < '2026-12-11'
        and j.posted_at >= '2026-11-01' and j.posted_at < '2026-12-15' group by 1 order by 1`);
    await q("closed_speed", `select count(*)::int n,
        percentile_cont(0.5) within group (order by extract(epoch from (j.closed_at - j.posted_at))/86400) as med_days_open,
        count(*) filter (where j.closed_at - j.posted_at < interval '14 days')::int closed_within_14d
      from jobs j where ${ANY} and j.closed_at is not null and j.posted_at >= '2026-11-15'`);
    await q("snapshots", `select day, sum(open_jobs)::int open_jobs, count(*)::int companies from company_daily group by 1 order by 1`);
    await q("snapshot_movers", `with a as (select company_id, open_jobs from company_daily where day = (select min(day) from company_daily where day >= '2026-12-11')),
        b as (select company_id, open_jobs from company_daily where day = (select max(day) from company_daily))
      select c.name, a.open_jobs as start_n, b.open_jobs as end_n, b.open_jobs - a.open_jobs as delta
      from a join b using (company_id) join companies c on c.id = company_id where a.open_jobs >= 10
      order by delta desc limit 15`);
    await q("snapshot_fallers", `with a as (select company_id, open_jobs from company_daily where day = (select min(day) from company_daily where day >= '2026-12-11')),
        b as (select company_id, open_jobs from company_daily where day = (select max(day) from company_daily))
      select c.name, a.open_jobs as start_n, b.open_jobs as end_n, b.open_jobs - a.open_jobs as delta
      from a join b using (company_id) join companies c on c.id = company_id where a.open_jobs >= 10
      order by delta asc limit 15`);
    await q("category", `select coalesce(p.category, 'unknown') cat, count(*)::int n, count(distinct j.company_id)::int companies
      from jobs j join companies c on c.id = j.company_id left join company_profiles p on p.company_id = c.id
      where ${LIVE} group by 1 order by n desc limit 25`).catch((e) => { out.category_error = String(e); });
    await q("ai_title_share", `select count(*) filter (where j.title ~* '\\m(ai|ml|llm|machine learning|genai|generative)\\M')::int ai_titles, count(*)::int n,
        count(*) filter (where j.posted_at >= '2026-12-01' and j.title ~* '\\m(ai|ml|llm|machine learning|genai|generative)\\M')::int ai_dec,
        count(*) filter (where j.posted_at >= '2026-12-01')::int dec_n
      from jobs j join companies c on c.id = j.company_id where ${LIVE}`);
    await q("entry_share_by_family", `select j.family, count(*)::int n, count(*) filter (where j.level in ('New grad','Intern'))::int entry
      from jobs j join companies c on c.id = j.company_id where ${LIVE} group by 1 order by n desc`);
    await q("yoe", `select substring(j.yoe from '^[0-9]+')::int y, count(*)::int n from jobs j join companies c on c.id = j.company_id
      where ${LIVE} and j.yoe <> '' group by 1 order by 1`);
    await q("metros", `with m(metro, re) as (values
        ('San Francisco Bay Area', 'san francisco|palo alto|mountain view|sunnyvale|san jose|santa clara|san mateo|menlo park|redwood city|oakland|cupertino|fremont|south san francisco|foster city|san carlos|milpitas|emeryville|berkeley'),
        ('New York City', 'new york|brooklyn|manhattan|\\mnyc\\M'),
        ('Seattle area', 'seattle|redmond|bellevue|kirkland'),
        ('Washington DC area', 'washington,? d\\.?c|district of columbia|arlington|mclean|reston|herndon|chantilly|annapolis junction|fort meade|columbia, md|bethesda|alexandria|fairfax|tysons|springfield, va|vienna, va|rockville|laurel, md|ashburn|dulles'),
        ('Los Angeles area', 'los angeles|santa monica|hawthorne|irvine|costa mesa|el segundo|culver city|pasadena|long beach|playa vista|burbank|torrance'),
        ('Boston area', 'boston|cambridge, ma|cambridge, massachusetts|waltham|somerville|burlington, ma|lexington, ma|bedford, ma'),
        ('Austin', 'austin'),
        ('Chicago', 'chicago'),
        ('Denver/Boulder', 'denver|boulder|aurora, co|colorado springs'),
        ('San Diego', 'san diego'),
        ('Atlanta', 'atlanta'),
        ('Dallas–Fort Worth', 'dallas|fort worth|plano|irving|richardson, tx|frisco'),
        ('Houston', 'houston'),
        ('Raleigh–Durham', 'raleigh|durham|research triangle|cary, nc|morrisville'),
        ('Richmond, VA', 'richmond, va|richmond, virginia'),
        ('Nashville', 'nashville'),
        ('Pittsburgh', 'pittsburgh'),
        ('Huntsville', 'huntsville'),
        ('Phoenix', 'phoenix|tempe|scottsdale|chandler'),
        ('Salt Lake City', 'salt lake|lehi|draper|provo'),
        ('Portland', 'portland, or|portland, oregon|hillsboro'),
        ('Miami', 'miami'),
        ('Philadelphia', 'philadelphia'),
        ('Minneapolis', 'minneapolis|st\\. paul'))
      select m.metro, count(*)::int n, count(*) filter (where ${PAY_OK})::int paid,
        percentile_cont(0.5) within group (order by ${MID}) filter (where ${PAY_OK}) as med_pay,
        count(*) filter (where j.setting='Hybrid')::int hybrid, count(*) filter (where j.setting='Remote')::int remote,
        count(*) filter (where j.posted_at >= '2026-12-01')::int dec_n,
        count(*) filter (where j.family = 'ML / AI')::int ml,
        count(*) filter (where j.clearance_required)::int clearance
      from jobs j join companies c on c.id = j.company_id join m on exists (select 1 from unnest(j.locations) l where l ~* m.re)
      where ${LIVE} group by 1 order by n desc`);
    await q("remote_pay_by_level", `select j.level, j.setting, count(*) filter (where ${PAY_OK})::int paid,
        percentile_cont(0.5) within group (order by ${MID}) filter (where ${PAY_OK}) as med_pay
      from jobs j join companies c on c.id = j.company_id where ${LIVE} group by 1,2 order by 1,2`);
    await q("pay_range_width", `select percentile_cont(0.5) within group (order by j.pay_max::float / nullif(j.pay_min,0)) as med_ratio,
        count(*) filter (where j.pay_max >= 2 * j.pay_min)::int wide, count(*)::int n
      from jobs j join companies c on c.id = j.company_id where ${LIVE} and ${PAY_OK} and j.pay_min is not null and j.pay_max is not null`);
    await q("new_grad_dec", `select count(*) filter (where j.level in ('New grad','Intern'))::int entry, count(*)::int n
      from jobs j join companies c on c.id = j.company_id where ${LIVE} and j.posted_at >= '2026-12-01'`);
    await q("overall_pay", `select count(*)::int paid, percentile_cont(0.5) within group (order by ${MID}) as med,
        percentile_cont(0.25) within group (order by ${MID}) as p25, percentile_cont(0.75) within group (order by ${MID}) as p75
      from jobs j join companies c on c.id = j.company_id where ${LIVE} and ${PAY_OK}`);
    await q("overall_pay_noneng_mgmt", `select percentile_cont(0.5) within group (order by ${MID}) as med
      from jobs j join companies c on c.id = j.company_id where ${LIVE} and ${PAY_OK} and j.family <> 'Eng management'`);
    await q("top_paying_companies", `select c.name, count(*)::int paid, percentile_cont(0.5) within group (order by ${MID}) as med_pay
      from jobs j join companies c on c.id = j.company_id where ${LIVE} and ${PAY_OK} group by c.name having count(*) >= 15 order by med_pay desc limit 20`);
  });
  console.log("PULSE_JSON_START");
  console.log(JSON.stringify(out));
  console.log("PULSE_JSON_END");
  await sql.end();
}

main().catch(async (e) => { console.error(e); await sql.end(); process.exit(1); });
