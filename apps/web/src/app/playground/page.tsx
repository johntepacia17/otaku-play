import { Poster } from '@otakuplay/poster-ui';

export const metadata = { title: 'Poster playground' };

const sample = {
  imageUrl:
    'https://cdn.myanimelist.net/s/common/uploaded_files/1790789167-afd00879ed6a6337c5bd2a12c5058385.jpeg',
  tag: 'NEWS',
  headline: 'THUNDER 3 SECOND SEASON ANNOUNCED FOR 2027',
  highlight: 'SECOND SEASON',
  subtitle: 'The supernatural mystery anime returns after its 12-episode run',
  brandName: 'Otaku Play',
  brandHandle: '@otakuplay11',
};

export default function Playground() {
  return (
    <main className="p-6">
      <h1 className="mb-4 text-xl font-semibold">Poster playground</h1>
      <div style={{ width: 540, height: 675, overflow: 'hidden' }}>
        <div style={{ transform: 'scale(0.5)', transformOrigin: 'top left' }}>
          <Poster {...sample} />
        </div>
      </div>
    </main>
  );
}
