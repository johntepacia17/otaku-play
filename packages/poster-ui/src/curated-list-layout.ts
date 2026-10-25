import { CURATED_LIST } from './tokens';

const MAX_SIZE = 66;
const MIN_SIZE = 38;
/** Average advance of Barlow Semi Condensed ExtraBold, in em, including spaces and digits. */
const CHAR_WIDTH = 0.5;

/**
 * Font size for the premiere date in a card's right-hand panel: as big as the score is, stepping down for
 * longer labels ("Jan 10", "January", "September") so they stay inside the panel.
 */
export function dateLabelSize(label: string): number {
  const room = CURATED_LIST.row.scorePanelWidth - 36;
  const size = Math.floor(room / (Math.max(1, label.length) * CHAR_WIDTH));
  return Math.min(MAX_SIZE, Math.max(MIN_SIZE, size));
}
