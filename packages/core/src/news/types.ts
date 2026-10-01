export interface FeedItem {
  guid: string;
  title: string;
  link: string;
  summary: string;
  thumbnailUrl: string | null;
  publishedAt: Date;
}

export interface RelatedEntry {
  type: 'anime' | 'manga';
  malId: number;
  title: string;
  url: string;
}

export interface ArticleDetails {
  bodyText: string;
  imageUrls: string[];
  ogImage: string | null;
  related: RelatedEntry[];
}
