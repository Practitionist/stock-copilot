import { redirect } from 'next/navigation';

/** The start screen is the question box now. Old links and saved shortcuts still work. */
export default function HomePage(): never { redirect('/ask'); }
