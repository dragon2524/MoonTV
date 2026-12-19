import { API_CONFIG, ApiSite, getConfig } from '@/lib/config';
import { SearchResult } from '@/lib/types';
import { cleanHtmlTags } from '@/lib/utils';

interface SearchApiItem {
  vod_id: string;
  vod_name: string;
  vod_pic: string;
  vod_remarks?: string;
  vod_play_url?: string;
  vod_class?: string;
  vod_year?: string;
  vod_content?: string;
  vod_douban_id?: number;
  type_name?: string;
}

interface SearchApiResponse {
  list?: SearchApiItem[];
  pagecount?: number;
}

export async function searchFromApi(
  apiSite: ApiSite,
  query: string,
  maxSearchPages?: number
): Promise<SearchResult[]> {
  try {
    const apiBaseUrl = apiSite.api;
    const apiUrl =
      apiBaseUrl + API_CONFIG.search.path + encodeURIComponent(query);
    const apiName = apiSite.name;

    // 添加超时处理（超时需要覆盖响应体读取，否则下游只返回响应头时请求会悬挂）
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 8000);

    let data: SearchApiResponse;
    try {
      const response = await fetch(apiUrl, {
        headers: API_CONFIG.search.headers,
        signal: controller.signal,
      });

      if (!response.ok) {
        return [];
      }

      data = await response.json();
    } finally {
      clearTimeout(timeoutId);
    }

    if (
      !data ||
      !data.list ||
      !Array.isArray(data.list) ||
      data.list.length === 0
    ) {
      return [];
    }
    // 处理第一页结果
    const results = data.list.map((item: SearchApiItem) => {
      let episodes: string[] = [];

      // 使用正则表达式从 vod_play_url 提取 m3u8 链接
      if (item.vod_play_url) {
        const m3u8Regex = /\$(https?:\/\/[^"'\s]+?\.m3u8)/g;
        // 先用 $$$ 分割
        const vod_play_url_array = item.vod_play_url.split('$$$');
        // 对每个分片做匹配，取匹配到最多的作为结果
        vod_play_url_array.forEach((url: string) => {
          const matches = url.match(m3u8Regex) || [];
          if (matches.length > episodes.length) {
            episodes = matches;
          }
        });
      }

      episodes = Array.from(new Set(episodes)).map((link: string) => {
        link = link.substring(1); // 去掉开头的 $
        const parenIndex = link.indexOf('(');
        return parenIndex > 0 ? link.substring(0, parenIndex) : link;
      });

      return {
        id: item.vod_id.toString(),
        title: item.vod_name.trim().replace(/\s+/g, ' '),
        poster: item.vod_pic,
        episodes,
        source: apiSite.key,
        source_name: apiName,
        class: item.vod_class,
        year: item.vod_year
          ? item.vod_year.match(/\d{4}/)?.[0] || ''
          : 'unknown',
        desc: cleanHtmlTags(item.vod_content || ''),
        type_name: item.type_name,
        douban_id: item.vod_douban_id,
      };
    });

    // 调用方可直接传入配置，避免每个源都重复读取一次管理员配置（N 次 DB 查询）
    const MAX_SEARCH_PAGES: number =
      maxSearchPages ?? (await getConfig()).SiteConfig.SearchDownstreamMaxPage;

    // 获取总页数
    const pageCount = data.pagecount || 1;
    // 确定需要获取的额外页数
    const pagesToFetch = Math.min(pageCount - 1, MAX_SEARCH_PAGES - 1);

    // 如果有额外页数，获取更多页的结果
    if (pagesToFetch > 0) {
      const additionalPagePromises = [];

      for (let page = 2; page <= pagesToFetch + 1; page++) {
        const pageUrl =
          apiBaseUrl +
          API_CONFIG.search.pagePath
            .replace('{query}', encodeURIComponent(query))
            .replace('{page}', page.toString());

        const pagePromise = (async () => {
          try {
            const pageController = new AbortController();
            const pageTimeoutId = setTimeout(
              () => pageController.abort(),
              8000
            );

            try {
              const pageResponse = await fetch(pageUrl, {
                headers: API_CONFIG.search.headers,
                signal: pageController.signal,
              });

              if (!pageResponse.ok) return [];

              const pageData = await pageResponse.json();

              if (!pageData || !pageData.list || !Array.isArray(pageData.list))
                return [];

              return pageData.list.map((item: SearchApiItem) => {
                let episodes: string[] = [];

                // 使用正则表达式从 vod_play_url 提取 m3u8 链接
                if (item.vod_play_url) {
                  const m3u8Regex = /\$(https?:\/\/[^"'\s]+?\.m3u8)/g;
                  episodes = item.vod_play_url.match(m3u8Regex) || [];
                }

                episodes = Array.from(new Set(episodes)).map((link: string) => {
                  link = link.substring(1); // 去掉开头的 $
                  const parenIndex = link.indexOf('(');
                  return parenIndex > 0 ? link.substring(0, parenIndex) : link;
                });

                return {
                  id: item.vod_id.toString(),
                  title: item.vod_name.trim().replace(/\s+/g, ' '),
                  poster: item.vod_pic,
                  episodes,
                  source: apiSite.key,
                  source_name: apiName,
                  class: item.vod_class,
                  year: item.vod_year
                    ? item.vod_year.match(/\d{4}/)?.[0] || ''
                    : 'unknown',
                  desc: cleanHtmlTags(item.vod_content || ''),
                  type_name: item.type_name,
                  douban_id: item.vod_douban_id,
                };
              });
            } finally {
              clearTimeout(pageTimeoutId);
            }
          } catch (error) {
            return [];
          }
        })();

        additionalPagePromises.push(pagePromise);
      }

      // 等待所有额外页的结果
      const additionalResults = await Promise.all(additionalPagePromises);

      // 合并所有页的结果
      additionalResults.forEach((pageResults) => {
        if (pageResults.length > 0) {
          results.push(...pageResults);
        }
      });
    }

    return results;
  } catch (error) {
    return [];
  }
}

// 匹配 m3u8 链接的正则
const M3U8_PATTERN = /(https?:\/\/[^"'\s]+?\.m3u8)/g;

// 聚合搜索的并发上限，避免一次性向所有源扇出大量子请求
const SEARCH_CONCURRENCY = 6;
// 进程内结果缓存，默认 60 秒；CDN 缓存仍由路由的 Cache-Control 控制
const SEARCH_CACHE_TTL = 60 * 1000;
const SEARCH_CACHE_MAX_ENTRIES = 200;
const searchResultCache = new Map<
  string,
  { expires: number; results: SearchResult[] }
>();

async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;
  const workerCount = Math.max(1, Math.min(limit, items.length));

  const workers = Array.from({ length: workerCount }, async () => {
    for (let index = cursor++; index < items.length; index = cursor++) {
      results[index] = await fn(items[index]);
    }
  });

  await Promise.all(workers);
  return results;
}

/**
 * 聚合所有可用源进行搜索：并发池 + 进程内短缓存。
 * 单个源失败不影响整体结果（searchFromApi 内部已兜底为空数组）。
 */
export async function searchAllSites(
  apiSites: ApiSite[],
  query: string,
  maxSearchPages: number,
  cacheTtl: number = SEARCH_CACHE_TTL
): Promise<SearchResult[]> {
  if (apiSites.length === 0) return [];

  const cacheKey = `${maxSearchPages}|${apiSites
    .map((site) => site.key)
    .sort()
    .join(',')}|${query}`;

  const cached = searchResultCache.get(cacheKey);
  if (cached) {
    if (cached.expires > Date.now()) {
      return cached.results;
    }
    searchResultCache.delete(cacheKey);
  }

  const pageResults = await mapWithConcurrency(
    apiSites,
    SEARCH_CONCURRENCY,
    (site) => searchFromApi(site, query, maxSearchPages)
  );
  const results = pageResults.flat();

  if (cacheTtl > 0) {
    if (searchResultCache.size >= SEARCH_CACHE_MAX_ENTRIES) {
      const oldestKey = searchResultCache.keys().next().value;
      if (oldestKey) searchResultCache.delete(oldestKey);
    }
    searchResultCache.set(cacheKey, {
      expires: Date.now() + cacheTtl,
      results,
    });
  }

  return results;
}

export async function getDetailFromApi(
  apiSite: ApiSite,
  id: string
): Promise<SearchResult> {
  if (apiSite.detail) {
    return handleSpecialSourceDetail(id, apiSite);
  }

  const detailUrl = `${apiSite.api}${API_CONFIG.detail.path}${id}`;

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 10000);

  let data: SearchApiResponse;
  try {
    const response = await fetch(detailUrl, {
      headers: API_CONFIG.detail.headers,
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new Error(`详情请求失败: ${response.status}`);
    }

    data = await response.json();
  } finally {
    clearTimeout(timeoutId);
  }

  if (
    !data ||
    !data.list ||
    !Array.isArray(data.list) ||
    data.list.length === 0
  ) {
    throw new Error('获取到的详情内容无效');
  }

  const videoDetail = data.list[0];
  let episodes: string[] = [];

  // 处理播放源拆分
  if (videoDetail.vod_play_url) {
    const playSources = videoDetail.vod_play_url.split('$$$');
    if (playSources.length > 0) {
      const mainSource = playSources[0];
      const episodeList = mainSource.split('#');
      episodes = episodeList
        .map((ep: string) => {
          const parts = ep.split('$');
          return parts.length > 1 ? parts[1] : '';
        })
        .filter(
          (url: string) =>
            url && (url.startsWith('http://') || url.startsWith('https://'))
        );
    }
  }

  // 如果播放源为空，则尝试从内容中解析 m3u8
  if (episodes.length === 0 && videoDetail.vod_content) {
    const matches = videoDetail.vod_content.match(M3U8_PATTERN) || [];
    episodes = matches.map((link: string) => link.replace(/^\$/, ''));
  }

  return {
    id: id.toString(),
    title: videoDetail.vod_name,
    poster: videoDetail.vod_pic,
    episodes,
    source: apiSite.key,
    source_name: apiSite.name,
    class: videoDetail.vod_class,
    year: videoDetail.vod_year
      ? videoDetail.vod_year.match(/\d{4}/)?.[0] || ''
      : 'unknown',
    desc: cleanHtmlTags(videoDetail.vod_content || ''),
    type_name: videoDetail.type_name,
    douban_id: videoDetail.vod_douban_id,
  };
}

async function handleSpecialSourceDetail(
  id: string,
  apiSite: ApiSite
): Promise<SearchResult> {
  const detailUrl = `${apiSite.detail}/index.php/vod/detail/id/${id}.html`;

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 10000);

  let html: string;
  try {
    const response = await fetch(detailUrl, {
      headers: API_CONFIG.detail.headers,
      signal: controller.signal,
    });

    if (!response.ok) {
      throw new Error(`详情页请求失败: ${response.status}`);
    }

    html = await response.text();
  } finally {
    clearTimeout(timeoutId);
  }

  let matches: string[] = [];

  if (apiSite.key === 'ffzy') {
    const ffzyPattern =
      /\$(https?:\/\/[^"'\s]+?\/\d{8}\/\d+_[a-f0-9]+\/index\.m3u8)/g;
    matches = html.match(ffzyPattern) || [];
  }

  if (matches.length === 0) {
    const generalPattern = /\$(https?:\/\/[^"'\s]+?\.m3u8)/g;
    matches = html.match(generalPattern) || [];
  }

  // 去重并清理链接前缀
  matches = Array.from(new Set(matches)).map((link: string) => {
    link = link.substring(1); // 去掉开头的 $
    const parenIndex = link.indexOf('(');
    return parenIndex > 0 ? link.substring(0, parenIndex) : link;
  });

  // 提取标题
  const titleMatch = html.match(/<h1[^>]*>([^<]+)<\/h1>/);
  const titleText = titleMatch ? titleMatch[1].trim() : '';

  // 提取描述
  const descMatch = html.match(
    /<div[^>]*class=["']sketch["'][^>]*>([\s\S]*?)<\/div>/
  );
  const descText = descMatch ? cleanHtmlTags(descMatch[1]) : '';

  // 提取封面
  const coverMatch = html.match(/(https?:\/\/[^"'\s]+?\.jpg)/g);
  const coverUrl = coverMatch ? coverMatch[0].trim() : '';

  // 提取年份
  const yearMatch = html.match(/>(\d{4})</);
  const yearText = yearMatch ? yearMatch[1] : 'unknown';

  return {
    id,
    title: titleText,
    poster: coverUrl,
    episodes: matches,
    source: apiSite.key,
    source_name: apiSite.name,
    class: '',
    year: yearText,
    desc: descText,
    type_name: '',
    douban_id: 0,
  };
}
