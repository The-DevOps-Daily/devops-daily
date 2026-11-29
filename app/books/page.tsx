import type { Metadata } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import {
  ArrowRight,
  BookOpen,
  Check,
  Cloud,
  Code2,
  Container,
  Database,
  ExternalLink,
  FileText,
  GitBranch,
  Library,
  Lightbulb,
  Mail,
  Rocket,
  Server,
  Shield,
  Terminal,
  Wrench,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import { PageHero } from '@/components/page-hero';
import { BreadcrumbSchema } from '@/components/schema-markup';
import { SectionHeader } from '@/components/section-header';
import { SectionSeparator } from '@/components/section-separator';
import { toJsonLd } from '@/lib/json-ld';
import { cn } from '@/lib/utils';

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || 'https://devops-daily.com';
const OUR_BOOK_PATH = '/books/devops-survival-guide';
const OUR_BOOK_COVER = '/images/books/devops-survival-guide/cover.webp';
const SAMPLE_PDF = '/books/the-devops-survival-guide-sample.pdf';

const title = 'DevOps Books';
const description =
  'The DevOps, SRE, cloud, Kubernetes, Linux, IaC and database books we recommend, plus The DevOps Survival Guide with a free sample.';

export const metadata: Metadata = {
  title,
  description,
  alternates: {
    canonical: '/books',
  },
  openGraph: {
    title: `${title} | DevOps Daily`,
    description,
    type: 'website',
    url: '/books',
    images: [
      {
        url: '/images/pages/books.jpg',
        width: 1200,
        height: 630,
        alt: 'DevOps Books',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: `${title} | DevOps Daily`,
    description,
    images: ['/images/pages/books.jpg'],
  },
};

interface Book {
  title: string;
  author: string;
  description: string;
  href: string;
  category: string;
  icon: LucideIcon;
  /** Real cover image, when we have one. Other books get a plain title cover. */
  cover?: { src: string; width: number; height: number };
  badges?: {
    text: string;
    variant?: 'default' | 'secondary' | 'outline' | 'destructive';
  }[];
  isAffiliate?: boolean;
  isClassic?: boolean;
  isPopular?: boolean;
  isNew?: boolean;
  publishYear?: string;
}

const categories: { id: string; name: string; icon: LucideIcon }[] = [
  { id: 'devops', name: 'DevOps & CI/CD', icon: GitBranch },
  { id: 'sre', name: 'SRE & Reliability', icon: Shield },
  { id: 'cloud', name: 'Cloud & Infrastructure', icon: Cloud },
  { id: 'containers', name: 'Containers & Kubernetes', icon: Container },
  { id: 'linux', name: 'Linux & Systems', icon: Terminal },
  { id: 'automation', name: 'Automation & IaC', icon: Wrench },
  { id: 'database', name: 'Databases', icon: Database },
];

const COVERS = {
  phoenix: { src: '/images/posts/books/phoenix-project.jpg', width: 334, height: 500 },
  sre: { src: '/images/posts/books/sre-book.jpg', width: 381, height: 500 },
  k8sInAction: { src: '/images/posts/books/k8s-in-action.jpg', width: 399, height: 500 },
  linuxBundle: { src: '/images/posts/books/linux-devops-bundle.png', width: 600, height: 800 },
};

const books: Book[] = [
  // DevOps & CI/CD
  {
    title: 'The Phoenix Project',
    author: 'Gene Kim, Kevin Behr, George Spafford',
    description:
      'A novel about IT, DevOps, and helping your business win. Follow an IT manager as he transforms a failing company.',
    href: 'https://amzn.to/4tnqnBZ',
    category: 'devops',
    icon: Rocket,
    cover: COVERS.phoenix,
    publishYear: '2013',
    badges: [{ text: 'Must Read', variant: 'default' }],
    isClassic: true,
    isPopular: true,
    isAffiliate: true,
  },
  {
    title: 'The DevOps Handbook',
    author: 'Gene Kim, Jez Humble, Patrick Debois, John Willis',
    description:
      'How to create world-class agility, reliability, and security in technology organizations.',
    href: 'https://amzn.to/4qsrDkl',
    category: 'devops',
    icon: BookOpen,
    publishYear: '2016',
    badges: [{ text: 'Comprehensive', variant: 'secondary' }],
    isClassic: true,
    isPopular: true,
    isAffiliate: true,
  },
  {
    title: 'Continuous Delivery',
    author: 'Jez Humble, David Farley',
    description: 'Reliable software releases through build, test, and deployment automation.',
    href: 'https://amzn.to/4r65fPa',
    category: 'devops',
    icon: GitBranch,
    publishYear: '2010',
    badges: [{ text: 'Technical', variant: 'outline' }],
    isClassic: true,
    isAffiliate: true,
  },
  {
    title: 'Accelerate',
    author: 'Nicole Forsgren, Jez Humble, Gene Kim',
    description:
      'Building and scaling high performing technology organizations. Based on rigorous research.',
    href: 'https://amzn.to/4ci8YnX',
    category: 'devops',
    icon: Zap,
    publishYear: '2018',
    badges: [{ text: 'Research-Based', variant: 'secondary' }],
    isPopular: true,
    isAffiliate: true,
  },

  // SRE & Reliability
  {
    title: 'Site Reliability Engineering',
    author: 'Betsy Beyer, Chris Jones, Jennifer Petoff, Niall Murphy',
    description:
      "How Google runs production systems. The definitive guide to SRE from Google's perspective.",
    href: 'https://sre.google/books/sre-book/',
    category: 'sre',
    icon: Shield,
    cover: COVERS.sre,
    publishYear: '2016',
    badges: [{ text: 'Free Online', variant: 'default' }],
    isClassic: true,
    isPopular: true,
  },
  {
    title: 'The Site Reliability Workbook',
    author: 'Betsy Beyer, Niall Murphy, David Rensin, Kent Kawahara',
    description:
      'Practical ways to implement SRE. Real-world examples and case studies from Google and beyond.',
    href: 'https://sre.google/books/workbook/',
    category: 'sre',
    icon: Shield,
    publishYear: '2018',
    badges: [{ text: 'Free Online', variant: 'default' }],
    isPopular: true,
  },
  {
    title: 'Building Secure and Reliable Systems',
    author: 'Heather Adkins, Betsy Beyer, Paul Blankinship, Ana Oprea',
    description:
      'Best practices for designing, implementing, and maintaining systems with security and reliability in mind.',
    href: 'https://sre.google/books/building-secure-reliable-systems/',
    category: 'sre',
    icon: Shield,
    publishYear: '2020',
    badges: [
      { text: 'Free Online', variant: 'default' },
      { text: 'Security', variant: 'outline' },
    ],
  },

  // Cloud & Infrastructure
  {
    title: 'Cloud Native DevOps with Kubernetes',
    author: 'John Arundel, Justin Domingus',
    description:
      'Building, deploying, and scaling modern applications in the cloud with Kubernetes best practices.',
    href: 'https://amzn.to/4knzI8P',
    category: 'cloud',
    icon: Cloud,
    publishYear: '2019',
    badges: [{ text: 'Practical', variant: 'secondary' }],
    isPopular: true,
    isAffiliate: true,
  },
  {
    title: 'AWS Certified Solutions Architect Study Guide',
    author: 'Ben Piper, David Clinton',
    description:
      'Comprehensive guide for AWS certification and architecting scalable systems on Amazon Web Services.',
    href: 'https://amzn.to/4aBCYKm',
    category: 'cloud',
    icon: Cloud,
    publishYear: '2020',
    badges: [{ text: 'Certification', variant: 'outline' }],
    isAffiliate: true,
  },

  // Containers & Kubernetes
  {
    title: 'Kubernetes in Action',
    author: 'Marko Lukša',
    description:
      'Learn Kubernetes from the ground up. Comprehensive guide covering core concepts to advanced patterns.',
    href: 'https://amzn.to/3OsD7XM',
    category: 'containers',
    icon: Container,
    cover: COVERS.k8sInAction,
    publishYear: '2018',
    badges: [{ text: 'In-Depth', variant: 'secondary' }],
    isPopular: true,
    isAffiliate: true,
  },
  {
    title: 'Docker Deep Dive',
    author: 'Nigel Poulton',
    description:
      'Zero to Docker in a single book. From basics to advanced features, production deployments.',
    href: 'https://amzn.to/4kq24iK',
    category: 'containers',
    icon: Container,
    publishYear: '2020',
    badges: [{ text: 'Beginner Friendly', variant: 'outline' }],
    isAffiliate: true,
  },
  {
    title: 'Kubernetes Up & Running',
    author: 'Brendan Burns, Joe Beda, Kelsey Hightower',
    description: 'Dive into the future of infrastructure. Learn from the creators of Kubernetes.',
    href: 'https://amzn.to/4a3rP4O',
    category: 'containers',
    icon: Container,
    publishYear: '2019',
    badges: [{ text: 'By K8s Creators', variant: 'default' }],
    isClassic: true,
    isAffiliate: true,
  },

  // Linux & Systems
  {
    title: 'The Linux Command Line',
    author: 'William Shotts',
    description:
      'A complete introduction to the Linux command line. Perfect for beginners and experienced users alike.',
    href: 'https://linuxcommand.org/tlcl.php',
    category: 'linux',
    icon: Terminal,
    publishYear: '2019',
    badges: [{ text: 'Free Online', variant: 'default' }],
    isPopular: true,
  },
  {
    title: 'Linux DevOps eBook Bundle',
    author: 'Bobby Iliev',
    description:
      'A comprehensive bundle covering Linux fundamentals to infrastructure management with Terraform. Perfect stepping stones into the vast world of technology.',
    href: 'https://leanpub.com/b/linux-devops-ebook-bundle',
    category: 'linux',
    icon: Library,
    cover: COVERS.linuxBundle,
    publishYear: '2024',
    badges: [
      { text: 'Bundle', variant: 'default' },
      { text: 'Beginner Friendly', variant: 'outline' },
    ],
    isNew: true,
    isAffiliate: true,
  },
  {
    title: 'UNIX and Linux System Administration Handbook',
    author: 'Evi Nemeth, Garth Snyder, Trent Hein, Ben Whaley',
    description:
      'The definitive guide to Unix and Linux system administration. Comprehensive reference for sysadmins.',
    href: 'https://amzn.to/4r5aOgw',
    category: 'linux',
    icon: Server,
    publishYear: '2017',
    badges: [{ text: 'Reference', variant: 'outline' }],
    isClassic: true,
    isAffiliate: true,
  },
  {
    title: 'How Linux Works',
    author: 'Brian Ward',
    description: 'What every superuser should know. Deep dive into the inner workings of Linux.',
    href: 'https://amzn.to/45WlENw',
    category: 'linux',
    icon: Terminal,
    publishYear: '2021',
    badges: [{ text: 'Technical', variant: 'secondary' }],
    isAffiliate: true,
  },

  // Automation & IaC
  {
    title: 'Terraform: Up & Running',
    author: 'Yevgeniy Brikman',
    description:
      'Writing infrastructure as code. From basics to production-grade Terraform deployments.',
    href: 'https://amzn.to/4ttsR1K',
    category: 'automation',
    icon: Wrench,
    publishYear: '2022',
    badges: [{ text: 'Practical', variant: 'secondary' }],
    isPopular: true,
    isAffiliate: true,
  },
  {
    title: 'Ansible for DevOps',
    author: 'Jeff Geerling',
    description:
      'Server and configuration management for humans. Learn Ansible from a practical perspective.',
    href: 'https://amzn.to/4tphxDK',
    category: 'automation',
    icon: Wrench,
    publishYear: '2020',
    badges: [{ text: 'Hands-On', variant: 'outline' }],
    isPopular: true,
    isAffiliate: true,
  },
  {
    title: 'Infrastructure as Code',
    author: 'Kief Morris',
    description:
      'Managing servers in the cloud. Patterns and practices for dynamic infrastructure.',
    href: 'https://amzn.to/4bIrB4i',
    category: 'automation',
    icon: Code2,
    publishYear: '2020',
    badges: [{ text: 'Patterns', variant: 'secondary' }],
    isAffiliate: true,
  },

  // Databases
  {
    title: 'Designing Data-Intensive Applications',
    author: 'Martin Kleppmann',
    description:
      'The big ideas behind reliable, scalable, and maintainable systems. Essential for backend engineers.',
    href: 'https://amzn.to/4tpxo50',
    category: 'database',
    icon: Database,
    publishYear: '2017',
    badges: [{ text: 'Must Read', variant: 'default' }],
    isClassic: true,
    isPopular: true,
    isAffiliate: true,
  },
  {
    title: 'Database Reliability Engineering',
    author: 'Laine Campbell, Charity Majors',
    description:
      'Designing and operating resilient database systems. Applying SRE principles to databases.',
    href: 'https://amzn.to/4r6u2m8',
    category: 'database',
    icon: Database,
    publishYear: '2017',
    badges: [{ text: 'SRE for DBs', variant: 'outline' }],
    isAffiliate: true,
  },
];

const isFreeOnline = (book: Book) => book.badges?.some((badge) => badge.text === 'Free Online');
const freeOnlineCount = books.filter(isFreeOnline).length;

const OUR_BOOK_POINTS = [
  '14 chapters, first edition 2026',
  'Free sample: the introduction and chapter 13',
  'PDF, EPUB, Kindle and paperback at launch',
];

const suggestBookUrl = `https://github.com/The-DevOps-Daily/devops-daily/issues/new?${new URLSearchParams(
  {
    title: 'Book Suggestion: [Book Title]',
    body: `## Book Suggestion

**Book Title:**
<!-- Enter the full title of the book -->

**Author(s):**
<!-- Enter the author name(s) -->

**Category:**
<!-- Select one: DevOps & CI/CD, SRE & Reliability, Cloud & Infrastructure, Containers & Kubernetes, Linux & Systems, Automation & IaC, Databases -->

**Why should this book be included?**
<!-- Explain why you think this book deserves a spot in our curated collection -->

**Book URL:**
<!-- Link to where people can find this book (Amazon, publisher, etc.) -->

**Is it a classic/must-read?**
<!-- Yes/No and why -->

**Additional Information:**
<!-- Any other relevant details (free online, certification prep, beginner-friendly, etc.) -->
`,
    labels: 'book-suggestion,content-request',
  }
).toString()}`;

const itemList = {
  '@context': 'https://schema.org',
  '@type': 'ItemList',
  name: 'DevOps Books',
  numberOfItems: books.length + 1,
  itemListElement: [
    {
      '@type': 'ListItem',
      position: 1,
      item: {
        '@type': 'Book',
        '@id': `${SITE_URL}${OUR_BOOK_PATH}#book`,
        name: 'The DevOps Survival Guide',
        url: `${SITE_URL}${OUR_BOOK_PATH}`,
        author: { '@type': 'Organization', name: 'DevOps Daily', url: SITE_URL },
      },
    },
    ...books.map((book, index) => ({
      '@type': 'ListItem',
      position: index + 2,
      item: {
        '@type': 'Book',
        name: book.title,
        author: book.author.split(', ').map((name) => ({ '@type': 'Person', name })),
        ...(book.publishYear && { datePublished: book.publishYear }),
      },
    })),
  ],
};

export default function BooksPage() {
  return (
    <div className="min-h-screen">
      <BreadcrumbSchema
        items={[
          { name: 'Home', url: '/' },
          { name: 'Books', url: '/books' },
        ]}
      />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: toJsonLd(itemList) }} />

      <PageHero
        title="DevOps Books"
        accentWord="Books"
        description="Books we recommend for DevOps, SRE, cloud, Linux and database work, from first steps to deep dives. Start with our own book, The DevOps Survival Guide."
        icon={Library}
        breadcrumbs={[{ label: 'Books' }]}
        stats={[
          { label: 'books', value: books.length },
          { label: 'free to read online', value: freeOnlineCount },
          { label: 'topics', value: categories.length },
        ]}
        sideContent={<CoverFan className="hidden w-[380px] xl:block 2xl:w-[440px]" />}
      >
        <CoverFan className="mx-auto mb-8 w-full max-w-[340px] sm:mx-0 sm:max-w-[400px] xl:hidden" />
        <div className="flex flex-col gap-3 sm:flex-row">
          <a href={SAMPLE_PDF} target="_blank" rel="noopener" className={primaryButton}>
            <FileText className="h-4 w-4" strokeWidth={1.5} />
            Read a free sample
          </a>
          <a href="#reading-list" className={secondaryButton}>
            Browse {books.length} books
            <ArrowRight className="h-4 w-4" strokeWidth={1.5} />
          </a>
        </div>
        <p className="mt-3 text-sm text-muted-foreground">
          The sample is the introduction and chapter 13 of The DevOps Survival Guide, 29 pages (PDF,
          1.5 MB). No sign-up needed.
        </p>
      </PageHero>

      <div className="container mx-auto px-4">
        <section aria-labelledby="our-book-heading" className="pt-10">
          <div className="grid overflow-hidden rounded-lg border border-border bg-card lg:grid-cols-[2fr_3fr]">
            <Link
              href={OUR_BOOK_PATH}
              tabIndex={-1}
              aria-hidden="true"
              className="flex items-center justify-center bg-muted/50 px-6 py-8 sm:py-10"
            >
              <Image
                src={OUR_BOOK_COVER}
                alt=""
                width={640}
                height={960}
                sizes="(min-width: 1024px) 15rem, 11rem"
                className="h-auto w-44 rounded-md border border-border shadow-xl lg:w-60"
              />
            </Link>
            <div className="flex flex-col justify-center gap-5 p-6 sm:p-8 lg:p-10">
              <span className="w-fit rounded-md border border-primary/20 bg-primary/5 px-3 py-1 font-mono text-xs text-primary">
                Our book
              </span>
              <div>
                <h2 id="our-book-heading" className="text-3xl font-bold tracking-tight sm:text-4xl">
                  The DevOps Survival Guide
                </h2>
                <p className="mt-2 text-lg font-semibold text-primary sm:text-xl">
                  Practical DevOps in the Age of AI Agents
                </p>
                <p className="mt-4 max-w-2xl leading-relaxed text-muted-foreground sm:text-lg">
                  For engineers doing DevOps work now that agents are part of the team. Each chapter
                  opens with a short scenario, gives practical advice, and ends with next steps that
                  fit in an ordinary week.
                </p>
              </div>
              <ul className="flex flex-col gap-2 text-sm sm:flex-row sm:flex-wrap sm:gap-x-6">
                {OUR_BOOK_POINTS.map((point) => (
                  <li key={point} className="flex items-start gap-1.5">
                    <Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                    {point}
                  </li>
                ))}
              </ul>
              <div className="flex flex-col gap-3 sm:flex-row">
                <Link href={`${OUR_BOOK_PATH}#early-access`} className={primaryButton}>
                  <Mail className="h-4 w-4" strokeWidth={1.5} />
                  Get it at launch
                </Link>
                <Link href={OUR_BOOK_PATH} className={secondaryButton}>
                  <BookOpen className="h-4 w-4" strokeWidth={1.5} />
                  See the contents
                </Link>
              </div>
            </div>
          </div>
        </section>

        <SectionSeparator command="ls books/" />

        <section id="reading-list" aria-labelledby="reading-list-heading" className="scroll-mt-24">
          <SectionHeader
            label="reading list"
            title="Books we recommend"
            description="Grouped by topic. Affiliate notice: links marked Affiliate are affiliate links, and we earn commissions when you shop through them."
          />

          <nav aria-label="Book topics" className="mb-10">
            <ul className="flex flex-wrap gap-2">
              {categories.map((category) => {
                const Icon = category.icon;
                return (
                  <li key={category.id}>
                    <a
                      href={`#topic-${category.id}`}
                      className="inline-flex items-center gap-2 rounded-md border border-border bg-card px-3 py-1.5 text-sm transition-colors hover:border-primary/50 hover:text-primary"
                    >
                      <Icon className="h-4 w-4 text-primary" strokeWidth={1.5} aria-hidden="true" />
                      {category.name}
                      <span className="font-mono text-xs text-muted-foreground">
                        {books.filter((book) => book.category === category.id).length}
                      </span>
                    </a>
                  </li>
                );
              })}
            </ul>
          </nav>

          <div className="space-y-12">
            {categories.map((category) => {
              const Icon = category.icon;
              const topicBooks = books.filter((book) => book.category === category.id);
              return (
                <section
                  key={category.id}
                  id={`topic-${category.id}`}
                  aria-labelledby={`topic-${category.id}-heading`}
                  className="scroll-mt-24"
                >
                  <div className="mb-4 flex items-center gap-2">
                    <Icon className="h-5 w-5 text-primary" strokeWidth={1.5} aria-hidden="true" />
                    <h3 id={`topic-${category.id}-heading`} className="text-lg font-semibold">
                      {category.name}
                    </h3>
                    <span className="font-mono text-xs text-muted-foreground">
                      {topicBooks.length}
                    </span>
                  </div>
                  <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                    {topicBooks.map((book) => (
                      <li key={book.title} className="flex">
                        <BookCard book={book} />
                      </li>
                    ))}
                  </ul>
                </section>
              );
            })}
          </div>
        </section>

        <section className="pb-16 pt-14">
          <div className="flex flex-col gap-5 rounded-lg border border-border bg-muted/30 p-6 sm:flex-row sm:items-center sm:p-8">
            <Lightbulb className="h-8 w-8 shrink-0 text-primary" strokeWidth={1.5} />
            <div className="flex-1">
              <h2 className="text-xl font-bold sm:text-2xl">Know a good book?</h2>
              <p className="mt-1 text-muted-foreground">
                Suggest a DevOps, SRE or cloud book for this list. The button opens a GitHub issue
                with a short form.
              </p>
            </div>
            <a
              href={suggestBookUrl}
              target="_blank"
              rel="noopener noreferrer"
              className={cn(secondaryButton, 'shrink-0 bg-background')}
            >
              Suggest a book
              <ExternalLink className="h-4 w-4" strokeWidth={1.5} />
            </a>
          </div>
        </section>
      </div>
    </div>
  );
}

const primaryButton =
  'inline-flex items-center justify-center gap-2 rounded-md bg-primary px-6 py-3 font-medium text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background';
const secondaryButton =
  'inline-flex items-center justify-center gap-2 rounded-md border border-border px-6 py-3 font-medium transition-colors hover:border-primary/50 hover:bg-muted/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background';

// Back to front. Our book sits in the middle, in front of four covers from the list.
const FAN = [
  { cover: COVERS.linuxBundle, className: 'left-[4%] bottom-[8%] w-[22%] -rotate-[14deg]' },
  { cover: COVERS.k8sInAction, className: 'right-[4%] bottom-[8%] w-[23%] rotate-[14deg]' },
  { cover: COVERS.phoenix, className: 'left-[16%] bottom-[5%] w-[25%] -rotate-[7deg]' },
  { cover: COVERS.sre, className: 'right-[16%] bottom-[5%] w-[26%] rotate-[7deg]' },
];

function CoverFan({ className }: { className?: string }) {
  return (
    <div
      role="img"
      aria-label="Covers of The DevOps Survival Guide, The Phoenix Project, Site Reliability Engineering, Kubernetes in Action and the Linux DevOps eBook Bundle"
      className={cn('relative aspect-[16/9]', className)}
    >
      {FAN.map(({ cover, className: position }) => (
        <Image
          key={cover.src}
          src={cover.src}
          alt=""
          width={cover.width}
          height={cover.height}
          sizes="8rem"
          className={cn(
            'absolute h-auto origin-bottom rounded-sm border border-border shadow-lg',
            position
          )}
        />
      ))}
      <Image
        src={OUR_BOOK_COVER}
        alt=""
        width={640}
        height={960}
        preload
        sizes="(min-width: 1280px) 11rem, 8rem"
        className="absolute bottom-[2%] left-1/2 h-auto w-[32%] -translate-x-1/2 rounded-md border border-border shadow-2xl"
      />
    </div>
  );
}

function BookCover({ book }: { book: Book }) {
  if (book.cover) {
    return (
      <Image
        src={book.cover.src}
        alt=""
        width={book.cover.width}
        height={book.cover.height}
        sizes="6rem"
        className="h-auto w-full rounded-sm border border-border shadow-sm"
      />
    );
  }
  const Icon = book.icon;
  // A plain title cover in the site's colours for books without a cover image.
  return (
    <div
      aria-hidden="true"
      className="relative flex aspect-[2/3] w-full flex-col overflow-hidden rounded-sm border border-border bg-muted py-2 pl-3.5 pr-2 shadow-sm"
    >
      <span className="absolute inset-y-0 left-0 w-1.5 bg-primary/70" />
      <Icon className="h-4 w-4 text-primary" strokeWidth={1.5} />
      <span className="mt-auto line-clamp-4 text-[10px] font-semibold leading-tight sm:text-[11px]">
        {book.title}
      </span>
    </div>
  );
}

const tagClass = 'rounded-md border px-2 py-0.5 font-mono text-[11px] leading-4';

function BookCard({ book }: { book: Book }) {
  const free = isFreeOnline(book);
  const tags = [
    ...(book.badges ?? []).map((badge) => badge.text),
    ...(book.isClassic ? ['Classic'] : []),
    ...(book.isPopular ? ['Popular'] : []),
    ...(book.isNew ? ['New'] : []),
  ];

  return (
    <article className="group relative flex w-full gap-4 rounded-lg border border-border bg-card p-4 transition-colors hover:border-primary/40 hover:bg-muted/30 has-[a:focus-visible]:ring-2 has-[a:focus-visible]:ring-ring">
      <div className="w-20 shrink-0 sm:w-24">
        <BookCover book={book} />
      </div>
      <div className="flex min-w-0 flex-1 flex-col">
        <h4 className="font-semibold leading-snug transition-colors group-hover:text-primary">
          <a
            href={book.href}
            target="_blank"
            rel="noopener noreferrer"
            className="after:absolute after:inset-0 after:rounded-lg focus-visible:outline-none"
          >
            {book.title}
          </a>
        </h4>
        <p className="mt-1 text-xs text-muted-foreground">
          {book.author}
          {book.publishYear && <span className="font-mono"> · {book.publishYear}</span>}
        </p>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{book.description}</p>
        <div className="mt-3 flex flex-wrap gap-1.5">
          {tags.map((tag) => (
            <span
              key={tag}
              className={cn(
                tagClass,
                tag === 'Free Online'
                  ? 'border-primary/30 bg-primary/10 text-primary'
                  : 'border-border text-muted-foreground'
              )}
            >
              {tag}
            </span>
          ))}
          {book.isAffiliate && (
            <span className={cn(tagClass, 'border-dashed border-border text-muted-foreground')}>
              Affiliate
            </span>
          )}
        </div>
        <span
          aria-hidden="true"
          className="mt-auto inline-flex items-center gap-1.5 pt-3 text-sm font-medium text-primary"
        >
          {free ? 'Read free online' : 'View book'}
          <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.5} />
        </span>
      </div>
    </article>
  );
}
