// Bildpfade der Investoren, erzeugt aus src/data/investors.ts (imageUrl).
// Die Dateien liegen in /public/images auf finclue.de und sind je rund 1 MB groß.
// Die App lädt sie deshalb verkleinert über den Bilddienst der Website.

const PHOTO_PATHS: Record<string, string> = {
  'abrams': '/images/abrams.png',
  'ackman': '/images/ackman-cartoon.png',
  'ainslie': '/images/ainslie.png',
  'akre': '/images/akre.png',
  'altarockpartners': '/images/altarockpartners.png',
  'ark_investment_management': '/images/ark_investment_management.png',
  'armitage': '/images/armitage.png',
  'aschenbrenner': '/images/neuer-investor.png',
  'bares': '/images/bares.png',
  'berkowitz': '/images/berkowitz.png',
  'bloomstran': '/images/bloomstran.png',
  'brenton': '/images/brenton.png',
  'buffett': '/images/buffett-cartoon.png',
  'burn': '/images/neuer-investor.png',
  'burry': '/images/burry-cartoon.png',
  'cantillon': '/images/cantillon.png',
  'check': '/images/neuer-investor.png',
  'chou': '/images/chou.png',
  'coleman': '/images/coleman.png',
  'cunniff': '/images/neuer-investor.png',
  'dalio': '/images/neuer-investor.png',
  'davis': '/images/davis.png',
  'dodgecox': '/images/dodgecox.png',
  'donaldsmith': '/images/donaldsmith.png',
  'dorsey': '/images/dorsey.png',
  'druckenmiller': '/images/druckenmiller.png',
  'duan': '/images/duan.png',
  'einhorn': '/images/einhorn.png',
  'ellenbogen': '/images/ellenbogen.png',
  'firsteagle': '/images/neuer-investor.png',
  'fisher': '/images/neuer-investor.png',
  'gates': '/images/gates.png',
  'gayner': '/images/gayner.png',
  'greenberg': '/images/greenberg.png',
  'greenblatt': '/images/neuer-investor.png',
  'greenbrier': '/images/neuer-investor.png',
  'greenhaven': '/images/greenhaven.png',
  'gregalexander': '/images/gregalexander.png',
  'haley': '/images/neuer-investor.png',
  'hawkins': '/images/neuer-investor.png',
  'hohn': '/images/hohn.png',
  'hong': '/images/neuer-investor.png',
  'icahn': '/images/icahn.png',
  'jensen': '/images/jensen.png',
  'kahn': '/images/neuer-investor.png',
  'kantesaria': '/images/kantesaria.png',
  'karr': '/images/karr.png',
  'katz': '/images/neuer-investor.png',
  'ketterer': '/images/ketterer.png',
  'klarman': '/images/klarman.png',
  'lawrence': '/images/neuer-investor.png',
  'lilu': '/images/lilu.png',
  'loeb': '/images/neuer-investor.png',
  'lou': '/images/neuer-investor.png',
  'mairspower': '/images/neuer-investor.png',
  'makaira': '/images/neuer-investor.png',
  'mandel': '/images/mandel.png',
  'marks': '/images/marks-cartoon.png',
  'martin': '/images/martin.png',
  'meridiancontrarian': '/images/neuer-investor.png',
  'meritage': '/images/meritage.png',
  'miller': '/images/neuer-investor.png',
  'muhlenkamp': '/images/neuer-investor.png',
  'munger': '/images/neuer-investor.png',
  'olstein': '/images/olstein.png',
  'pabrai': '/images/pabrai-cartoon.png',
  'patientcapital': '/images/neuer-investor.png',
  'peltz': '/images/peltz.png',
  'polen': '/images/polen.png',
  'pzena': '/images/pzena.png',
  'rochon': '/images/neuer-investor.png',
  'roepers': '/images/neuer-investor.png',
  'rogers': '/images/neuer-investor.png',
  'rolfe': '/images/rolfe.png',
  'russo': '/images/russo.png',
  'smith': '/images/smith.png',
  'soros': '/images/greenberg.png',
  'sosin': '/images/neuer-investor.png',
  'spier': '/images/spier.png',
  'tangen': '/images/neuer-investor.png',
  'tarasoff': '/images/neuer-investor.png',
  'tepper': '/images/tepper.png',
  'thiel': '/images/neuer-investor.png',
  'torray': '/images/neuer-investor.png',
  'train': '/images/train.png',
  'triplefrond': '/images/neuer-investor.png',
  'tweedy_browne_fund_inc': '/images/neuer-investor.png',
  'ubben': '/images/ubben.png',
  'vandenberg': '/images/neuer-investor.png',
  'viking': '/images/viking.png',
  'vinall': '/images/vinall.png',
  'vulcanvalue': '/images/vulcanvalue.png',
  'watsa': '/images/watsa.png',
  'weitz': '/images/neuer-investor.png',
  'welling': '/images/neuer-investor.png',
  'whitman': '/images/neuer-investor.png',
  'wyden': '/images/neuer-investor.png',
  'yacktman': '/images/yacktman.png',
};

const BASE_URL = 'https://finclue.de';
// Breiten, die der Bilddienst der Website annimmt
const WIDTHS = [64, 96, 128, 256, 384];

/** Verkleinertes Investorenbild für eine Kantenlänge in Punkten, oder null ohne Bild */
export function getInvestorPhoto(slug: string, sizePt = 44): string | null {
  const path = PHOTO_PATHS[slug];
  // Das Platzhalterbild der Website sagt nichts aus: dann lieber die Initialen
  if (!path || path.endsWith('neuer-investor.png')) return null;
  const want = sizePt * 3; // dreifache Pixeldichte
  const w = WIDTHS.find(x => x >= want) ?? WIDTHS[WIDTHS.length - 1];
  return `${BASE_URL}/_next/image?url=${encodeURIComponent(path)}&w=${w}&q=75`;
}

/** Für bestehende Aufrufer: Slug → Bildadresse in Listen-Größe */
export const INVESTOR_PHOTOS: Record<string, string> = Object.fromEntries(
  Object.keys(PHOTO_PATHS).map(slug => [slug, getInvestorPhoto(slug, 44) as string]),
);
