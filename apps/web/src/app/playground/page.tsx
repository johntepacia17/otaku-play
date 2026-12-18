import {
  AnniversaryPoster,
  CuratedListPage,
  Poster,
  RankingPoster,
  RecommendationPoster,
  type CuratedListPosterItem,
} from '@otakuplay/poster-ui';

export const metadata = { title: 'Poster playground' };

const upcomingRows: [string, string, string, string, string | null, string | null][] = [
  [
    "Frieren: Beyond Journey's End Season 3",
    'Sousou no Frieren 3rd Season',
    'Madhouse',
    'Jan 2',
    'Fri · 23:00 JST',
    null,
  ],
  [
    'Kaiju No. 8 Season 3',
    'Kaijuu 8-gou 3rd Season',
    'Production I.G',
    'Jan 3',
    'Sat · 23:00 JST',
    null,
  ],
  [
    'Solo Leveling Season 3',
    'Ore dake Level Up na Ken 3rd Season',
    'A-1 Pictures',
    'Jan 4',
    'Sun · 00:00 JST',
    null,
  ],
  [
    'The Apothecary Diaries Season 3',
    'Kusuriya no Hitorigoto 3rd Season',
    'OLM',
    'Jan 9',
    'Fri',
    null,
  ],
  ['Grand Blue Season 4', 'Grand Blue Season 4', 'Zero-G', 'Jan 10', 'Sat · 22:00 JST', null],
  [
    'Dr. Stone: Science Future Part 4',
    'Dr. Stone: Science Future 4',
    'TMS Entertainment',
    'Jan 15',
    'Thu',
    null,
  ],
  ['Oshi no Ko Season 4', '[Oshi no Ko] 4th Season', 'Doga Kobo', 'January', 'Date TBA', null],
  [
    'Spice and Wolf Season 2',
    'Ookami to Koushinryou 2nd Season',
    'Passione',
    'February',
    'Date TBA',
    null,
  ],
  ["Hell's Paradise Season 3", 'Jigokuraku 3rd Season', 'MAPPA', 'TBA', null, null],
  [
    'A very long English title that keeps going to check the ellipsis in the row',
    'Nagai Nagai Eigo Daimei Sono Roomaji',
    'Studio',
    'TBA',
    null,
    null,
  ],
];

const upcomingItems: CuratedListPosterItem[] = upcomingRows.map(
  ([displayTitle, title, , dateLabel, dateSub], index) => ({
    displayTitle,
    title,
    year: 2027,
    type: 'TV',
    episodes: index % 3 === 0 ? 12 : null,
    score: null,
    coverUrl: null,
    genres: [['Action', 'Fantasy'], ['Comedy', 'Romance'], ['Drama']][index % 3],
    dateLabel,
    dateSub,
  }),
);

const imageUrl =
  'https://cdn.myanimelist.net/s/common/uploaded_files/1790789167-afd00879ed6a6337c5bd2a12c5058385.jpeg';

const brand = { brandName: 'Otaku Play', brandHandle: '@otakuplay11' };

const samples = [
  {
    imageUrl,
    tag: 'NEWS',
    headline: 'THUNDER 3 SECOND SEASON ANNOUNCED FOR 2027',
    highlight: 'SECOND SEASON',
    subtitle: 'The supernatural mystery anime returns after its 12-episode run',
    ...brand,
  },
  // Longest allowed copy: 12-word headline plus a long subtitle.
  {
    imageUrl,
    tag: 'TRAILER',
    headline: 'WITCH ON THE HOLY NIGHT FILM REVEALS FINAL TRAILER AND STAFF FOR NOVEMBER',
    highlight: 'FINAL TRAILER',
    subtitle: "ufotable's film opens in Japan on November 20 with a theme song by supercell",
    ...brand,
  },
  // Short headline, no subtitle.
  {
    imageUrl,
    tag: 'NEWS',
    headline: 'SPY FAMILY SEASON 4 CONFIRMED',
    highlight: 'SEASON 4',
    subtitle: null,
    ...brand,
  },
];

const season = [
  [
    'Bleach: Thousand-Year Blood War - The Calamity',
    'Bleach: Sennen Kessen-hen - Kashin-tan',
    9.02,
    'Pierrot',
  ],
  [
    'Mushoku Tensei: Jobless Reincarnation Season 3',
    'Mushoku Tensei III: Isekai Ittara Honki Dasu',
    8.7,
    'Studio Bind',
  ],
  ['You and I Are Polar Opposites Season 2', 'Seihantai na Kimi to Boku S2', 8.51, 'Doga Kobo'],
  [
    'Love Unseen Beneath the Clear Night Sky',
    'Toumei na Yoru ni Kakeru Kimi to, Me ni Mienai Koi o Suru',
    8.42,
    'Studio A',
  ],
  ['Jaadugar: A Witch in Mongolia', 'Tenmaku no Jaadugar', 8.39, 'Bones'],
  ['Grand Blue Season 3', 'Grand Blue Season 3', 8.33, 'Zero-G'],
  ['Smoking Behind the Supermarket with You', 'Super no Ura de Yani Suu Futari', 8.24, 'Studio B'],
  ['Though I Am an Inept Villainess', 'Futsutsuka na Akujo dewa Gozaimasu ga', 8.23, 'Studio C'],
  ['Saga of Tanya the Evil II', 'Youjo Senki II', 8.12, 'NUT'],
  [
    'The 100 Girlfriends Who Really, Really, Really, Really, Really Love You Season 3',
    'Kimi no Koto ga Daidaidaidaidaisuki na 100-nin no Kanojo S3',
    8.07,
    'Bibury',
  ],
] as const;

const rankingItems = season.map(([displayTitle, title, score, studio], i) => ({
  rank: i + 1,
  displayTitle,
  title,
  score,
  coverUrl: null,
  type: 'TV',
  studio,
}));

const anniversaries = [
  {
    headline: '20 YEARS AGO TODAY',
    highlight: '20 YEARS',
    premiered: '2006-10-03',
    forDate: '2026-10-03',
    anime: {
      displayTitle: 'D.Gray-man',
      title: 'D.Gray-man',
      type: 'TV',
      episodes: 103,
      studio: 'TMS Entertainment',
      coverUrl: imageUrl,
    },
  },
  {
    headline: '25 YEARS AGO TODAY',
    highlight: '25 YEARS',
    premiered: '2001-07-20',
    forDate: '2026-07-20',
    anime: {
      displayTitle: 'Spirited Away: The Long Title Of A Film That Needs Two Lines On The Poster',
      title: 'Sen to Chihiro no Kamikakushi',
      type: 'MOVIE',
      episodes: 1,
      studio: null,
      coverUrl: imageUrl,
    },
  },
];

const recommendations = [
  {
    liked: {
      displayTitle: "Frieren: Beyond Journey's End",
      title: 'Sousou no Frieren',
      year: 2023,
      type: 'TV',
      episodes: 28,
      score: 9.3,
      coverUrl: imageUrl,
    },
    pick: {
      displayTitle: 'Mushishi',
      title: 'Mushi-Shi',
      year: 2005,
      type: 'TV',
      episodes: 26,
      score: 8.66,
      coverUrl: imageUrl,
      genres: ['Adventure', 'Fantasy', 'Mystery'],
    },
  },
  // Longest realistic titles, and a headline that wraps to two lines.
  {
    liked: {
      displayTitle: 'The 100 Girlfriends Who Really, Really, Really, Really, Really Love You',
      title: 'Kimi no Koto ga Daidaidaidaidaisuki na 100-nin no Kanojo',
      year: 2023,
      type: 'TV',
      episodes: 12,
      score: 7.93,
      coverUrl: imageUrl,
    },
    pick: {
      displayTitle:
        'Rascal Does Not Dream of Bunny Girl Senpai Movie: Rascal Does Not Dream of a Dreaming Girl',
      title: 'Seishun Buta Yarou wa Yumemiru Shoujo no Yume wo Minai',
      year: 2019,
      type: 'MOVIE',
      episodes: 1,
      score: 8.67,
      coverUrl: imageUrl,
      genres: ['Drama', 'Romance', 'Supernatural'],
    },
    headline: 'YOU WILL LOVE THIS ONE TOO',
    highlight: 'LOVE',
  },
  // Too new to have a score: no genres, no cover, no romaji line.
  {
    liked: {
      displayTitle: 'Mushishi',
      title: 'Mushishi',
      year: null,
      type: null,
      episodes: null,
      score: null,
      coverUrl: null,
    },
    pick: {
      displayTitle: 'Brand New Anime',
      title: 'Brand New Anime',
      year: null,
      type: 'TV',
      episodes: null,
      score: null,
      coverUrl: null,
    },
  },
];

export default function Playground() {
  return (
    <main className="p-6">
      <h1 className="mb-4 text-xl font-semibold">Poster playground</h1>
      <div className="flex flex-wrap gap-6">
        {samples.map((sample) => (
          <div key={sample.headline} style={{ width: 540, height: 675, overflow: 'hidden' }}>
            <div style={{ transform: 'scale(0.5)', transformOrigin: 'top left' }}>
              <Poster {...sample} />
            </div>
          </div>
        ))}
      </div>
      <h2 className="mb-4 mt-8 text-lg font-semibold">Season ranking</h2>
      <div className="flex flex-wrap gap-6">
        {[10, 5].map((size) => (
          <div key={size} style={{ width: 540, height: 675, overflow: 'hidden' }}>
            <div style={{ transform: 'scale(0.5)', transformOrigin: 'top left' }}>
              <RankingPoster
                heroImageUrl={imageUrl}
                tag="SEASON RANKING"
                headline={`TOP ${size} ANIME OF SUMMER 2026`}
                highlight="SUMMER 2026"
                items={rankingItems.slice(0, size)}
                sourceNote="Scores: MyAnimeList · as of Oct 3, 2026"
                {...brand}
              />
            </div>
          </div>
        ))}
      </div>
      <h2 className="mb-4 mt-8 text-lg font-semibold">Weekly ranking</h2>
      <div className="flex flex-wrap gap-6">
        {[10, 5].map((size) => (
          <div key={size} style={{ width: 540, height: 675, overflow: 'hidden' }}>
            <div style={{ transform: 'scale(0.5)', transformOrigin: 'top left' }}>
              <RankingPoster
                heroImageUrl={imageUrl}
                tag="WEEKLY RANKING"
                headline="FALL 2026 TOP ANIME: WEEK 2"
                highlight="WEEK 2"
                items={rankingItems.slice(0, size).map((item, index) => ({
                  ...item,
                  rankChange: [0, 1, -1, null, 2, 0, 3, -2, -1, 1][index] ?? null,
                  badge: index === 3 || index === 6 ? 'FIRST EP' : null,
                }))}
                sourceNote=""
                footerNote=""
                championBadge="2ND WEEK AT #1"
                {...brand}
              />
            </div>
          </div>
        ))}
      </div>
      <h2 className="mb-4 mt-8 text-lg font-semibold">Upcoming season</h2>
      <div className="flex flex-wrap gap-6">
        {[0, 1, 2].map((pageIndex) => (
          <div key={pageIndex} style={{ width: 540, height: 675, overflow: 'hidden' }}>
            <div style={{ transform: 'scale(0.5)', transformOrigin: 'top left' }}>
              <CuratedListPage
                heroImageUrl={imageUrl}
                tag="UPCOMING SEASON"
                listTitle="WINTER 2027 ANIME TO WATCH"
                items={upcomingItems.slice(pageIndex * 4, pageIndex * 4 + 4)}
                firstNumber={pageIndex * 4 + 1}
                total={upcomingItems.length}
                position={pageIndex + 2}
                pageCount={4}
                layout="rows"
                {...brand}
              />
            </div>
          </div>
        ))}
      </div>
      <h2 className="mb-4 mt-8 text-lg font-semibold">Anime recommendation</h2>
      <div className="flex flex-wrap gap-6">
        {recommendations.map((rec) => (
          <div key={rec.pick.displayTitle} style={{ width: 540, height: 675, overflow: 'hidden' }}>
            <div style={{ transform: 'scale(0.5)', transformOrigin: 'top left' }}>
              <RecommendationPoster
                heroImageUrl={rec.pick.coverUrl}
                tag="WATCH NEXT"
                headline={rec.headline ?? 'YOU MIGHT LIKE'}
                highlight={rec.highlight ?? 'MIGHT LIKE'}
                liked={rec.liked}
                pick={rec.pick}
                {...brand}
              />
            </div>
          </div>
        ))}
      </div>
      <h2 className="mb-4 mt-8 text-lg font-semibold">On this day (anniversary)</h2>
      <div className="flex flex-wrap gap-6">
        {anniversaries.map((a) => (
          <div key={a.anime.displayTitle} style={{ width: 540, height: 675, overflow: 'hidden' }}>
            <div style={{ transform: 'scale(0.5)', transformOrigin: 'top left' }}>
              <AnniversaryPoster
                heroImageUrl={a.anime.coverUrl}
                tag="ON THIS DAY"
                headline={a.headline}
                highlight={a.highlight}
                anime={a.anime}
                premiered={a.premiered}
                forDate={a.forDate}
                {...brand}
              />
            </div>
          </div>
        ))}
      </div>
    </main>
  );
}
