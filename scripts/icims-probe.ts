// Temporary: live check of the iCIMS reader from GitHub Actions (removed before merge).
import { fetchIcims, icimsName, listIcimsPostings } from "../lib/server/ats/icims";
import { normalize } from "../lib/server/normalize";

async function main() {
  const found = ["abudhabi-nyu", "academiccareers-udst", "accesssolutions-skyclimber", "acip-generalrv", "admcareers-redcoats", "administrative-usta", "administrators-ocps", "adminjobs-sutterhealth", "admiralsecuritycareers-redcoats", "advantagecarecareers-ahrc", "afscareers-epikafleet", "agency-magnera", "aidatlanta-aidshealth", "aircareers-isofamily", "aircomfort-solutionstulsa", "airportcenterparking-tlrgc", "alabamaexternal-mobisalabamallc", "alexleecareers-alexlee", "alleganynursingandrehab-careers-fundltc", "alliedhealth-beaumonthospital", "alphapaving-paveamerica", "alternacs-paychex", "amazinglashstudio-wellbizbrands", "americas-cookmedical", "amplify-hearing", "amtcareers-endeavorair", "analystcareers-analysisgroup", "andrewjackson-puzzlehr", "apac-blackhawknetwork", "apac-cookmedical", "apac-external-aitworldwide", "apac-zebra", "apaccareers-trinseo", "apcjobs-sutterhealth", "apdintake-austintexas", "app-baycaremedicalgroup", "app-career-curanahealth", "application-oneblood", "apply-fastenterprises", "apply-servicon", "applyatmarketsource-msc", "arbor-metals", "arc-onesolutions", "argcareers-bridgenext", "argentina-bridgestone", "aristacare-kphhealthcareservices", "artemisarc-aptiveresources", "ascensionjobs1-ascension", "ascicareers-wilson", "asia-associatecareers-lw", "asiacareers-celanese", "careers-apexservicepartners", "careers-aphl", "careers-apogeeusa", "careers-application-racker", "careers-appliedmemeticsllc", "careers-appliedsystems", "careers-applusna", "careers-aptiveresources", "careers-araglegal", "careers-arcadia", "careers-arcwoodenviro", "careers-ardenteagle", "careers-arh", "careers-arizonacollege", "careers-arrowtransportation", "careers-ars", "careers-asc", "careers-aspireindiana", "careers-assemblyapac", "careers-assemblyglobalmena", "careers-asurion", "careers-atcc", "careers-atchleyair", "careers-athletico", "careers-atipt", "careers-atl", "careers-atlantiscasino", "careers-atlasair", "careers-atlasworldgroupinc", "careers-attainfinance", "careers-audacy", "careers-audubon", "careers-aurora", "careers-aurora-group", "careers-axosbank", "careers-axway", "careers-bancorpbank", "careers-bancroft", "careers-bank-cffc", "careers-banyanglobal", "careers-baptisthealthal", "careers-baptistneighborhoodhospital", "careers-barrios", "careers-bassettservices", "careers-bayfronthealth", "careers-bcferries", "careers-bcore", "careers-bdobelgium", "careers-bdssolutions", "careers-belterraandameristarsckc", "careers-benefitcosmeticsuk", "careers-bergaila", "careers-bergelectric", "careers-berkeys", "careers-berkley", "careers-berkleycaregroup", "careers-bernhard", "careers-berrydunn", "careers-bestmsls", "careers-betterhealthgroup", "careers-beyondsoft", "careers-bgca", "careers-bhshealth", "careers-bigsmiles", "careers-bklynlibrary", "careers-blackhawknetwork", "careers-blarneycastleoil", "careers-bluegracegroup", "careers-bluehalo", "careers-bluehawaiian", "careers-blueheron", "careers-bluekai", "careers-blueridgehealth", "careers-bncollege", "careers-bncsystems", "careers-bocusa", "careers-bohlereng", "careers-bosselman", "careers-bostonpizza", "careers-boydstire", "careers-brampton", "careers-brandesassociates", "apply-centurion", "careers-bridgenext", "careers-zebra", "careers-fastenterprises", "careers-appliedmemetics"].map((board) => ({ board }));
  const rows: [string, number, number][] = [];
  const t0 = Date.now();
  for (const c of found.slice(0, 400)) {
    if (Date.now() - t0 > 6 * 60_000) break;
    try {
      const l = await listIcimsPostings(c.board);
      const { classifyFamily } = await import("../lib/server/classify");
      rows.push([c.board, l.length, l.filter((p) => classifyFamily(p.title)).length]);
    } catch (e) {
      rows.push([c.board, -1, 0]);
      if (!/404/.test((e as Error).message)) console.log(`${c.board}: ${(e as Error).message}`);
    }
  }
  const ok = rows.filter((r) => r[1] >= 0);
  console.log(`listed ${rows.length}: ok ${ok.length}, failed ${rows.length - ok.length}; with 3+ sw titles: ${ok.filter((r) => r[2] >= 3).length}; with 10+: ${ok.filter((r) => r[2] >= 10).length}`);
  const top = ok.sort((a, b) => b[2] - a[2]).slice(0, 15);
  console.log("top: " + top.map((r) => `${r[0]} ${r[2]}/${r[1]}`).join(", "));
  for (const [b] of top.slice(0, 3)) {
    const t = Date.now();
    const got = await fetchIcims(b);
    const norm = got.map((p) => normalize(p, b)).filter(Boolean);
    console.log(`${b}: name=${await icimsName(b)} read=${got.length} normalized(US sw)=${norm.length} ${Date.now() - t}ms`);
    for (const p of got.slice(0, 4)) console.log(`   ${p.title} | ${p.locations.join(" / ")} | ${p.employmentType} | pay=${p.pay} | posted=${p.postedAt?.toISOString()} | desc=${p.html.length}ch`);
  }
}
main();
