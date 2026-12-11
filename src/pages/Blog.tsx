import React, { useState, useEffect, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { supabase } from '../supabase';
import { LocaleLink } from '../i18n/LocaleLink';
import { BookOpen, Sparkles, ArrowRight, Clock, User, Rss } from 'lucide-react';
import { Reveal } from '../design-system';
import { staggerDelay } from '../design-system/motion';
import { ResearchLinkHub } from '../components/seo/ResearchLinkHub';
import { usePageSeo } from '../seo/SeoProvider';
import { blogExcerpt, blogPath } from '../lib/blogUrl';
import { readingTimeMinutes, type BlogPostRecord } from '../lib/blog';
import { resolveBlogCoverImage } from '../lib/blogProductMatch';
import { useBlogProductCatalog } from '../hooks/useBlogProductCatalog';

const BLOG_INDEX_SEO = {
  title: 'Research Journal | Research Peptides EU',
  description:
    'Scientific insights on peptide research, laboratory handling, and EU research supply — from Research Peptides EU.',
  canonicalPath: '/blog',
} as const;

const POSTS_PER_PAGE = 12;

const TOPIC_FILTERS = [
  { id: 'all', label: 'All Topics', terms: [] as string[] },
  { id: 'synthesis', label: 'Handling & Storage', terms: ['storage', 'lyophil', 'reconstitut', 'bacteriostatic', 'water', 'stabil'] },
  { id: 'coa', label: 'COA & Testing', terms: ['coa', 'hplc', 'purity', 'test', 'analytical', 'batch'] },
  { id: 'wholesale', label: 'Bulk & Wholesale', terms: ['wholesale', 'bulk', 'tier', 'supply', 'europe', 'uk', 'nl'] },
  { id: 'compounds', label: 'Compounds & Pens', terms: ['retatrutide', 'tirzepatide', 'semaglutide', 'bpc', 'tb-500', 'cjc', 'ipamorelin', 'kpv', 'pen', 'capsule'] },
] as const;

export default function Blog() {
  const [posts, setPosts] = useState<BlogPostRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchParams] = useSearchParams();
  const { products } = useBlogProductCatalog();

  const activeTopic = searchParams.get('topic') || 'all';
  const rawPage = Number(searchParams.get('page') || '1');
  const requestedPage = Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1;

  usePageSeo(BLOG_INDEX_SEO);

  useEffect(() => {
    const fetchPosts = async () => {
      try {
        const { data } = await supabase.from('blog_posts').select('*').order('created_at', { ascending: false });
        if (data) setPosts(data);
      } catch (error) {
        console.error('Error fetching blog posts:', error);
      } finally {
        setLoading(false);
      }
    };
    fetchPosts();
  }, []);

  const filteredPosts = useMemo(() => {
    const filter = TOPIC_FILTERS.find((f) => f.id === activeTopic);
    if (!filter || filter.terms.length === 0) return posts;
    return posts.filter((post) => {
      const haystack = `${post.title || ''} ${String(post.content || '').slice(0, 600)}`.toLowerCase();
      return filter.terms.some((term) => haystack.includes(term));
    });
  }, [posts, activeTopic]);

  const totalPages = Math.max(1, Math.ceil(filteredPosts.length / POSTS_PER_PAGE));
  const currentPage = Math.min(requestedPage, totalPages);
  const paginatedPosts = useMemo(() => {
    const start = (currentPage - 1) * POSTS_PER_PAGE;
    return filteredPosts.slice(start, start + POSTS_PER_PAGE);
  }, [filteredPosts, currentPage]);

  const pageHref = (page: number, topic = activeTopic) => {
    const params = new URLSearchParams();
    if (topic && topic !== 'all') params.set('topic', topic);
    if (page > 1) params.set('page', String(page));
    const qs = params.toString();
    return qs ? `/blog?${qs}` : '/blog';
  };

  return (
    <div className="bg-white min-h-screen">
      <section className="bg-gray-50 border-b border-gray-100 pt-24 pb-20 relative overflow-hidden">
        <div className="absolute top-0 right-0 w-[40%] h-full bg-brand-500/5 -skew-x-12 translate-x-1/2" />
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 relative z-10">
          <Reveal className="max-w-3xl">
            <div className="flex items-center gap-2 mb-6">
              <Sparkles className="h-4 w-4 text-brand-600" />
              <span className="text-xs font-black uppercase tracking-[0.3em] text-brand-600">
                Research Peptides EU Journals
              </span>
            </div>
            <h1 className="mb-8">
              Scientific <br />
              <span className="text-brand-600">Insights</span> & Research.
            </h1>
            <p className="text-xl text-gray-500 font-medium leading-relaxed max-w-xl mb-6">
              Deep dives into peptide synthesis, biological activity, and global research trends. Curated for the
              modern scientific community.
            </p>
            <div className="flex flex-wrap items-center gap-3">
              {TOPIC_FILTERS.map((topic) => (
                <LocaleLink
                  key={topic.id}
                  to={pageHref(1, topic.id)}
                  className={`px-4 py-2 rounded-full text-xs font-bold border transition-colors ${
                    activeTopic === topic.id
                      ? 'bg-brand-600 text-white border-brand-600'
                      : 'bg-white text-gray-600 border-gray-200 hover:border-brand-300 hover:text-brand-700'
                  }`}
                >
                  {topic.label}
                </LocaleLink>
              ))}
              <a
                href="/rss.xml"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-xs font-bold border border-gray-200 bg-white text-gray-600 hover:border-brand-300 hover:text-brand-700 transition-colors"
              >
                <Rss className="h-3.5 w-3.5" aria-hidden />
                RSS Feed
              </a>
            </div>
          </Reveal>
        </div>
      </section>

      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-20">
        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-12">
            {[...Array(6)].map((_, i) => (
              <div key={i} className="space-y-4">
                <div className="aspect-[16/10] bg-gray-100 rounded-[2.5rem] animate-pulse" />
                <div className="h-8 bg-gray-100 rounded-xl w-3/4 animate-pulse" />
                <div className="h-4 bg-gray-100 rounded-lg w-1/2 animate-pulse" />
              </div>
            ))}
          </div>
        ) : filteredPosts.length === 0 ? (
          <div className="text-center py-32 bg-gray-50 rounded-[3rem] border border-gray-100 shadow-sm">
            <BookOpen className="mx-auto h-16 w-16 text-gray-200 mb-6" />
            <h3 className="text-2xl font-black text-gray-900 mb-2">No Publication Records</h3>
            <p className="text-gray-400 font-medium">
              Archived journals will appear here once peer-review is complete.
            </p>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-12">
              {paginatedPosts.map((post, idx) => {
                const href = blogPath(post);
                const coverImage = resolveBlogCoverImage(post.title, post.image_url, products);
                return (
                  <Reveal
                    key={post.id}
                    as="article"
                    delay={staggerDelay(idx)}
                    className="group flex flex-col"
                  >
                    <LocaleLink
                      to={href}
                      className="block relative aspect-[16/10] rounded-[2.5rem] overflow-hidden bg-gray-100 mb-8 shadow-xl shadow-gray-200/20"
                    >
                      {coverImage ? (
                        <img
                          src={coverImage}
                          alt={post.title}
                          width={960}
                          height={600}
                          loading="lazy"
                          className="w-full h-full object-cover motion-safe:group-hover:scale-110 transition-transform duration-1000 motion-reduce:transition-none"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center bg-brand-50 text-brand-200">
                          <BookOpen className="h-12 w-12" />
                        </div>
                      )}
                      <div className="absolute top-6 left-6 flex gap-2">
                        <span className="px-4 py-1.5 bg-white/90 backdrop-blur-md rounded-full text-[10px] font-black uppercase tracking-widest text-gray-900 shadow-sm">
                          Research
                        </span>
                      </div>
                    </LocaleLink>

                    <div className="px-2 flex-grow flex flex-col">
                      <div className="flex items-center gap-6 text-[10px] font-black uppercase tracking-widest text-gray-400 mb-5">
                        <span className="flex items-center gap-2">
                          <Clock className="h-3 w-3" /> {readingTimeMinutes(String(post.content || ''))} min read
                        </span>
                        <span className="flex items-center gap-2">
                          <User className="h-3 w-3" /> Editorial Team
                        </span>
                      </div>

                      <h2 className="text-2xl font-black text-gray-900 mb-4 line-clamp-2 leading-tight group-hover:text-brand-600 transition-colors">
                        {post.title}
                      </h2>

                      <p className="text-gray-500 font-medium leading-relaxed mb-8 line-clamp-3">
                        {blogExcerpt(String(post.content || ''))}
                      </p>

                      <div className="mt-auto">
                        <LocaleLink
                          to={href}
                          className="inline-flex items-center gap-2 text-[10px] font-black uppercase tracking-widest text-brand-600 group-hover:gap-4 transition-all"
                        >
                          Explore Article <ArrowRight className="h-3 w-3" />
                        </LocaleLink>
                      </div>
                    </div>
                  </Reveal>
                );
              })}
            </div>

            {totalPages > 1 ? (
              <nav aria-label="Blog pagination" className="mt-16 flex flex-wrap items-center justify-center gap-2">
                {currentPage > 1 ? (
                  <LocaleLink
                    to={pageHref(currentPage - 1)}
                    className="px-4 py-2 rounded-xl border border-gray-200 text-xs font-bold text-gray-700 hover:border-brand-300"
                  >
                    Previous
                  </LocaleLink>
                ) : null}
                {Array.from({ length: totalPages }, (_, i) => i + 1).map((pageNum) => (
                  <LocaleLink
                    key={pageNum}
                    to={pageHref(pageNum)}
                    aria-current={pageNum === currentPage ? 'page' : undefined}
                    className={`px-4 py-2 rounded-xl text-xs font-bold border ${
                      pageNum === currentPage
                        ? 'bg-brand-600 text-white border-brand-600'
                        : 'border-gray-200 text-gray-700 hover:border-brand-300'
                    }`}
                  >
                    {pageNum}
                  </LocaleLink>
                ))}
                {currentPage < totalPages ? (
                  <LocaleLink
                    to={pageHref(currentPage + 1)}
                    className="px-4 py-2 rounded-xl border border-gray-200 text-xs font-bold text-gray-700 hover:border-brand-300"
                  >
                    Next
                  </LocaleLink>
                ) : null}
              </nav>
            ) : null}
          </>
        )}
      </section>

      <ResearchLinkHub variant="compact" markets={['eu', 'es']} />
    </div>
  );
}
