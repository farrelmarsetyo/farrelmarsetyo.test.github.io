// PlaceholderImage: the picture of an item, at the size a card or a page
// needs. When the item has no picture (or the file named in the content could
// not be found) a quiet framed plate with the item's year is shown instead, so
// cards keep their shape and nothing ever looks broken.
// Pictures were resized by the build; the browser picks the smallest file that
// is sharp enough.
// Safe to change: the look in PlaceholderImage.css.
import type { JSX } from 'react';
import { settings, wording } from '../../content';
import type { SiteImage } from '../../content';
import { DESKTOP_MIN_WIDTH } from '../../state/breakpoint';
import './PlaceholderImage.css';

/**
 * 'thumb': the small square of a compact card.
 * 'wide':  the picture on top of a featured card, cut to 16:9.
 * 'full':  the whole picture in its own proportions, on an item's page.
 */
export type ImageShape = 'thumb' | 'wide' | 'full';

export interface ItemImageProps {
  /** item.image; null when the item names no picture. */
  image: SiteImage | null;
  shape: ImageShape;
  /** How wide the picture is shown, as CSS (used to pick the right file). Default: the content column. */
  sizes?: string;
  /** A few characters set in the plate when there is no picture, e.g. the item's year. */
  mark?: string;
  /** The picture only repeats what the words next to it say (a card): screen readers skip it. */
  decorative?: boolean;
  /** Fetch it straight away (the picture at the top of an open item). Otherwise it is fetched when it comes near the screen. */
  eager?: boolean;
}

export interface PlaceholderImageProps {
  shape: ImageShape;
  /** What a screen reader says. Default: "No picture yet" from wording.yml. */
  label?: string;
  mark?: string;
  decorative?: boolean;
}

/** Side of the square of a compact card at the usual text size, in pixels (CSS makes it as tall as two lines of text). */
export const THUMB_SIZE = 48;

/** "url 112w, url 640w, url 1280w": the files the browser may choose from. */
export function srcSetOf(image: Extract<SiteImage, { kind: 'image' }>): string {
  return image.variants.map((variant) => `${variant.url} ${variant.width}w`).join(', ');
}

/** How wide a picture in the content column is shown: the column on a wide screen, the whole screen on a phone. */
export function columnSizes(): string {
  return `(min-width: ${DESKTOP_MIN_WIDTH}px) ${settings.layout.contentWidth}px, 100vw`;
}

export function PlaceholderImage({ shape, label, mark, decorative = false }: PlaceholderImageProps): JSX.Element {
  const className = `item-image item-image--${shape} item-image--empty`;
  const text = mark ? <span className="item-image__mark">{mark}</span> : null;
  if (decorative) {
    return (
      <span className={className} aria-hidden="true">
        {text}
      </span>
    );
  }
  return (
    <span className={className} role="img" aria-label={label || wording.content.placeholderImageAlt}>
      {text}
    </span>
  );
}

export function ItemImage({ image, shape, sizes, mark, decorative = false, eager = false }: ItemImageProps): JSX.Element {
  if (image === null || image.kind === 'placeholder') {
    return <PlaceholderImage shape={shape} mark={mark} decorative={decorative} />;
  }
  const smallest = image.variants[0];
  const largest = image.variants[image.variants.length - 1];
  const alt = decorative ? '' : image.alt;
  const loading = eager ? 'eager' : 'lazy';
  if (shape === 'thumb') {
    // The smallest file is twice the square's size: sharp on dense screens, a few kilobytes.
    return <img className="item-image item-image--thumb" src={smallest.url} width={THUMB_SIZE} height={THUMB_SIZE} alt={alt} loading={loading} decoding="async" />;
  }
  return (
    <img
      className={`item-image item-image--${shape}`}
      src={largest.url}
      srcSet={srcSetOf(image)}
      sizes={sizes ?? columnSizes()}
      // The real size: the browser keeps the right space free before the picture arrives.
      width={image.width}
      height={image.height}
      alt={alt}
      loading={loading}
      decoding="async"
    />
  );
}
