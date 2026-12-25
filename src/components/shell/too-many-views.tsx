import { PageHeader } from './page-header';

/** In place of a screen, for the rare person (or program) that opened hundreds in an hour. Not a fault, so it does not look like one. */
export const TooManyViews = ({ title, wait }: { title: string; wait: string }) => (
  <>
    <PageHeader title={title} />
    <p role="status" className="max-w-prose">{wait}</p>
  </>
);
