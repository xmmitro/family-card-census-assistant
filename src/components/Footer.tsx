import { UiLanguage } from '../types';

interface FooterProps {
  lang: UiLanguage;
}

const GITHUB_URL = 'https://github.com/xmmitro';
const LINKEDIN_URL = 'https://www.linkedin.com/in/sumitrokapali';
const AUTHOR_NAME = 'Sumitro Kapali';

function GitHubIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      className="w-4 h-4 shrink-0"
    >
      <path d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0 1 12 6.844a9.59 9.59 0 0 1 2.504.337c1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.02 10.02 0 0 0 22 12.017C22 6.484 17.522 2 12 2Z" />
    </svg>
  );
}

function LinkedInIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      className="w-4 h-4 shrink-0"
    >
      <path d="M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286ZM5.337 7.433a2.062 2.062 0 0 1-2.063-2.065 2.064 2.064 0 1 1 2.063 2.065Zm1.782 13.019H3.555V9h3.564v11.452ZM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003Z" />
    </svg>
  );
}

export function Footer({ lang }: FooterProps) {
  const year = new Date().getFullYear();

  return (
    <footer className="mt-auto bg-[#f9f8f4] border-t-2 border-[#1a1b1a]">
      <div className="max-w-[1600px] mx-auto px-4 sm:px-9 py-2.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 text-xs text-[#5e635e]">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <span>
            {lang === 'bn' ? 'নির্মাতা ও নকশা:' : 'Designed & built by'}{' '}
            <a
              href={LINKEDIN_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="font-semibold text-[#1a1b1a] underline decoration-[#1e5a3c] underline-offset-2 hover:text-[#1e5a3c] transition-colors"
            >
              {AUTHOR_NAME}
            </a>
          </span>
          <span aria-hidden="true" className="hidden sm:inline text-[#d5d7d3]">
            •
          </span>
          <span className="tabular-nums">© {year} FamilyCard Scan</span>
        </div>

        <nav
          aria-label="Developer profiles"
          className="flex items-center gap-2.5"
        >
          <a
            href={GITHUB_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 min-h-[32px] px-2.5 py-1 border border-[#d5d7d3] rounded-[3px] font-mono text-[0.65rem] text-[#1a1b1a] bg-transparent hover:bg-white hover:border-[#1a1b1a] transition-colors whitespace-nowrap"
          >
            <GitHubIcon />
            <span>GitHub ↗</span>
          </a>

          <a
            href={LINKEDIN_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 min-h-[32px] px-2.5 py-1 border border-[#d5d7d3] rounded-[3px] font-mono text-[0.65rem] text-[#1a1b1a] bg-transparent hover:bg-white hover:border-[#1a1b1a] transition-colors whitespace-nowrap"
          >
            <LinkedInIcon />
            <span>LinkedIn ↗</span>
          </a>
        </nav>
      </div>
    </footer>
  );
}
