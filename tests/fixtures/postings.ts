// Hand-written postings in the shape each ATS's public API returns (see lib/server/ats/*).
// Not real jobs.
export const greenhouseJobs = {
  jobs: [
    {
      id: 7001,
      title: "Senior Backend Engineer, Payments",
      updated_at: "2026-12-08T10:00:00-05:00",
      first_published: "2026-12-07T09:00:00-05:00",
      location: { name: "Remote - US" },
      absolute_url: "https://boards.greenhouse.io/acme/jobs/7001",
      departments: [{ name: "Engineering" }],
      offices: [{ name: "Remote", location: null }],
      content:
        "&lt;p&gt;&lt;strong&gt;What you&#39;ll do&lt;/strong&gt;&lt;/p&gt;&lt;ul&gt;&lt;li&gt;Build and run the Go services that move money&lt;/li&gt;&lt;li&gt;Join the on-call rotation one week in six&lt;/li&gt;&lt;/ul&gt;" +
        "&lt;p&gt;&lt;strong&gt;What you&#39;ll need&lt;/strong&gt;&lt;/p&gt;&lt;ul&gt;&lt;li&gt;5+ years of experience building backend systems in Golang&lt;/li&gt;&lt;li&gt;Strong PostgreSQL skills&lt;/li&gt;&lt;/ul&gt;" +
        "&lt;p&gt;&lt;strong&gt;Nice to have&lt;/strong&gt;&lt;/p&gt;&lt;ul&gt;&lt;li&gt;Kafka and Kubernetes&lt;/li&gt;&lt;/ul&gt;" +
        "&lt;p&gt;The base salary range for this role is $180,000 - $220,000 USD.&lt;/p&gt;",
    },
    {
      id: 7002,
      title: "Account Executive, Enterprise",
      updated_at: "2026-12-08T10:00:00Z",
      location: { name: "New York, NY" },
      absolute_url: "https://boards.greenhouse.io/acme/jobs/7002",
      departments: [{ name: "Sales" }],
      offices: [],
      content: "&lt;p&gt;Sell things.&lt;/p&gt;",
    },
    {
      id: 7003,
      title: "Software Engineer (New Grad 2027)",
      updated_at: "2026-12-09T08:00:00Z",
      location: { name: "San Francisco, CA" },
      absolute_url: "https://boards.greenhouse.io/acme/jobs/7003",
      departments: [{ name: "Engineering" }],
      offices: [{ name: "San Francisco", location: "San Francisco, CA" }],
      content: "&lt;h3&gt;Responsibilities&lt;/h3&gt;&lt;ul&gt;&lt;li&gt;Write TypeScript and React for our dashboard&lt;/li&gt;&lt;/ul&gt;&lt;p&gt;We work hybrid, 3 days a week in the office.&lt;/p&gt;",
    },
  ],
  meta: { total: 3 },
};

export const leverJobs = [
  {
    id: "a1b2c3",
    text: "Machine Learning Engineer, Ranking",
    hostedUrl: "https://jobs.lever.co/acme/a1b2c3",
    applyUrl: "https://jobs.lever.co/acme/a1b2c3/apply",
    createdAt: 1765200000000,
    descriptionBody: "<div>We rank things.</div>",
    lists: [
      { text: "What you'll do", content: "<li>Train ranking models with PyTorch</li><li>Run online experiments</li>" },
      { text: "Qualifications", content: "<li>3+ years of experience in Python</li>" },
    ],
    additional: "<div>Benefits: lots.</div>",
    categories: { commitment: "Full-time", department: "Engineering", location: "New York, NY", team: "ML", allLocations: ["New York, NY"] },
    workplaceType: "hybrid",
    salaryRange: { currency: "USD", interval: "per-year-salary", min: 165000, max: 210000 },
  },
  {
    id: "d4e5f6",
    text: "Recruiter",
    hostedUrl: "https://jobs.lever.co/acme/d4e5f6",
    createdAt: 1765200000000,
    descriptionBody: "<div>Hire people.</div>",
    lists: [],
    categories: { location: "Remote" },
    workplaceType: "remote",
  },
];

export const ashbyJobs = {
  apiVersion: "1",
  jobs: [
    {
      id: "uuid-1",
      title: "Staff Site Reliability Engineer",
      department: "Engineering",
      team: "Infrastructure",
      employmentType: "FullTime",
      location: "Seattle",
      secondaryLocations: [{ location: "Remote (US)" }],
      publishedAt: "2026-12-01T12:00:00.000Z",
      isListed: true,
      isRemote: false,
      workplaceType: "Hybrid",
      jobUrl: "https://jobs.ashbyhq.com/acme/uuid-1",
      applyUrl: "https://jobs.ashbyhq.com/acme/uuid-1/application",
      descriptionHtml: "<h2>About the role</h2><ul><li>Keep Kubernetes clusters healthy across regions</li><li>Write Terraform</li></ul><h2>Requirements</h2><ul><li>8+ years of experience in infrastructure</li></ul>",
      compensation: {
        compensationTiers: [{ components: [{ compensationType: "Salary", interval: "1 YEAR", currencyCode: "USD", minValue: 230000, maxValue: 280000 }] }],
      },
    },
    { id: "uuid-2", title: "Backend Engineer", isListed: false, jobUrl: "https://jobs.ashbyhq.com/acme/uuid-2", descriptionHtml: "" },
  ],
};
