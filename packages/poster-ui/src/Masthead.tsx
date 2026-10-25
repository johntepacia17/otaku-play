import { POSTER } from './tokens';

const { masthead: M, colors: C } = POSTER;

/** Brand row across the top of every poster: name left, handle right, rule underneath. */
export function Masthead({
  brandName,
  brandHandle,
  padding = POSTER.padding,
}: {
  brandName: string;
  brandHandle: string;
  padding?: number;
}) {
  return (
    <div
      style={{
        position: 'absolute',
        left: padding,
        right: padding,
        top: M.top,
        textShadow: '0 2px 10px rgba(0,0,0,0.65)',
      }}
    >
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'baseline',
          fontSize: M.fontSize,
          fontWeight: 700,
          letterSpacing: 0.5,
        }}
      >
        <span>{brandName}</span>
        <span>{brandHandle}</span>
      </div>
      <div style={{ height: 2, background: C.divider, marginTop: M.ruleGap }} />
    </div>
  );
}
