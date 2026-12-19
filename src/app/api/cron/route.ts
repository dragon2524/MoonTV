/* eslint-disable no-console */

import { NextRequest, NextResponse } from 'next/server';

import { db } from '@/lib/db';
import { fetchVideoDetail } from '@/lib/fetchVideoDetail';
import { SearchResult } from '@/lib/types';

export const runtime = 'edge';

// Serverless / Edge 平台在响应返回后会冻结或终止实例，fire-and-forget 的后台任务
// 随时可能被中断（且无法感知失败）。这里改为显式 await + 软超时：
// 在平台执行时限内尽量完成刷新，超时则返回已完成的部分结果。
// Edge Runtime 的请求时限通常为 30s，保留 5s 余量用于组装响应。
const CRON_MAX_DURATION_MS = 25_000;

interface RefreshSummary {
  users: number;
  playRecords: { scanned: number; updated: number };
  favorites: { scanned: number; updated: number };
  timedOut: boolean;
}

export async function GET(request: NextRequest) {
  // 只记录路径，不记录完整 URL（避免 ?token=<CRON_SECRET> 落入日志）
  console.log(`[cron] ${request.nextUrl.pathname}`);

  // 鉴权：/api/cron 不在 middleware 的认证范围内，需要在路由内自行校验
  // 配置了 CRON_SECRET 时，要求 Authorization: Bearer <secret> 或 ?token=<secret>
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret) {
    // 未配置密钥时，生产环境拒绝执行，避免任何人都能触发全量刷新（滥用 / 资源耗尽）
    if (process.env.NODE_ENV === 'production') {
      console.error('[cron] 未配置 CRON_SECRET，拒绝执行');
      return NextResponse.json(
        {
          success: false,
          message: 'CRON_SECRET is not configured',
        },
        { status: 503 }
      );
    }
    console.warn('[cron] 未配置 CRON_SECRET，仅非生产环境允许匿名触发');
  } else {
    const authHeader = request.headers.get('authorization') || '';
    const bearerToken = authHeader.startsWith('Bearer ')
      ? authHeader.slice('Bearer '.length).trim()
      : '';
    const queryToken = request.nextUrl.searchParams.get('token') || '';
    if (bearerToken !== cronSecret && queryToken !== cronSecret) {
      return NextResponse.json(
        { success: false, message: 'Unauthorized' },
        { status: 401 }
      );
    }
  }

  try {
    console.log('Cron job triggered:', new Date().toISOString());

    const result = await refreshRecordAndFavorites(
      Date.now() + CRON_MAX_DURATION_MS
    );

    return NextResponse.json({
      success: true,
      message: result.timedOut
        ? 'Cron job partially executed (time limit reached)'
        : 'Cron job executed successfully',
      timestamp: new Date().toISOString(),
      result,
    });
  } catch (error) {
    console.error('Cron job failed:', error);

    return NextResponse.json(
      {
        success: false,
        message: 'Cron job failed',
        error: error instanceof Error ? error.message : 'Unknown error',
        timestamp: new Date().toISOString(),
      },
      { status: 500 }
    );
  }
}

/**
 * 刷新全部用户的播放记录 / 收藏集数。
 * @param deadline 超时时间戳，超过后停止处理并标记 timedOut
 */
async function refreshRecordAndFavorites(
  deadline: number
): Promise<RefreshSummary> {
  const summary: RefreshSummary = {
    users: 0,
    playRecords: { scanned: 0, updated: 0 },
    favorites: { scanned: 0, updated: 0 },
    timedOut: false,
  };

  if (
    (process.env.NEXT_PUBLIC_STORAGE_TYPE || 'localstorage') === 'localstorage'
  ) {
    console.log('跳过刷新：当前使用 localstorage 存储模式');
    return summary;
  }

  const isTimedOut = () => Date.now() >= deadline;

  try {
    const users = await db.getAllUsers();
    if (process.env.USERNAME && !users.includes(process.env.USERNAME)) {
      users.push(process.env.USERNAME);
    }
    summary.users = users.length;

    // 函数级缓存：key 为 `${source}+${id}`，值为 Promise<VideoDetail | null>
    const detailCache = new Map<string, Promise<SearchResult | null>>();

    // 获取详情 Promise（带缓存和错误处理）
    const getDetail = async (
      source: string,
      id: string,
      fallbackTitle: string
    ): Promise<SearchResult | null> => {
      const key = `${source}+${id}`;
      let promise = detailCache.get(key);
      if (!promise) {
        promise = fetchVideoDetail({
          source,
          id,
          fallbackTitle: fallbackTitle.trim(),
        })
          .then((detail) => {
            // 成功时才缓存结果
            const successPromise = Promise.resolve(detail);
            detailCache.set(key, successPromise);
            return detail;
          })
          .catch((err) => {
            console.error(`获取视频详情失败 (${source}+${id}):`, err);
            return null;
          });
      }
      return promise;
    };

    for (const user of users) {
      if (isTimedOut()) {
        summary.timedOut = true;
        console.warn(`刷新超时，剩余用户未处理: ${user}`);
        break;
      }

      console.log(`开始处理用户: ${user}`);

      // 播放记录
      try {
        const playRecords = await db.getAllPlayRecords(user);
        const totalRecords = Object.keys(playRecords).length;

        for (const [key, record] of Object.entries(playRecords)) {
          if (isTimedOut()) {
            summary.timedOut = true;
            break;
          }

          try {
            const [source, id] = key.split('+');
            if (!source || !id) {
              console.warn(`跳过无效的播放记录键: ${key}`);
              continue;
            }

            const detail = await getDetail(source, id, record.title);
            if (!detail) {
              console.warn(`跳过无法获取详情的播放记录: ${key}`);
              continue;
            }

            summary.playRecords.scanned++;

            const episodeCount = detail.episodes?.length || 0;
            if (episodeCount > 0 && episodeCount !== record.total_episodes) {
              await db.savePlayRecord(user, source, id, {
                title: detail.title || record.title,
                source_name: record.source_name,
                cover: detail.poster || record.cover,
                index: record.index,
                total_episodes: episodeCount,
                play_time: record.play_time,
                year: detail.year || record.year,
                total_time: record.total_time,
                save_time: record.save_time,
                search_title: record.search_title,
              });
              summary.playRecords.updated++;
              console.log(
                `更新播放记录: ${record.title} (${record.total_episodes} -> ${episodeCount})`
              );
            }
          } catch (err) {
            console.error(`处理播放记录失败 (${key}):`, err);
            // 继续处理下一个记录
          }
        }

        console.log(
          `播放记录处理完成: ${summary.playRecords.scanned}/${totalRecords}`
        );
      } catch (err) {
        console.error(`获取用户播放记录失败 (${user}):`, err);
      }

      // 收藏
      try {
        const favorites = await db.getAllFavorites(user);
        const totalFavorites = Object.keys(favorites).length;

        for (const [key, fav] of Object.entries(favorites)) {
          if (isTimedOut()) {
            summary.timedOut = true;
            break;
          }

          try {
            const [source, id] = key.split('+');
            if (!source || !id) {
              console.warn(`跳过无效的收藏键: ${key}`);
              continue;
            }

            const favDetail = await getDetail(source, id, fav.title);
            if (!favDetail) {
              console.warn(`跳过无法获取详情的收藏: ${key}`);
              continue;
            }

            summary.favorites.scanned++;

            const favEpisodeCount = favDetail.episodes?.length || 0;
            if (favEpisodeCount > 0 && favEpisodeCount !== fav.total_episodes) {
              await db.saveFavorite(user, source, id, {
                title: favDetail.title || fav.title,
                source_name: fav.source_name,
                cover: favDetail.poster || fav.cover,
                year: favDetail.year || fav.year,
                total_episodes: favEpisodeCount,
                save_time: fav.save_time,
                search_title: fav.search_title,
              });
              summary.favorites.updated++;
              console.log(
                `更新收藏: ${fav.title} (${fav.total_episodes} -> ${favEpisodeCount})`
              );
            }
          } catch (err) {
            console.error(`处理收藏失败 (${key}):`, err);
            // 继续处理下一个收藏
          }
        }

        console.log(
          `收藏处理完成: ${summary.favorites.scanned}/${totalFavorites}`
        );
      } catch (err) {
        console.error(`获取用户收藏失败 (${user}):`, err);
      }
    }

    console.log('刷新播放记录/收藏任务完成');
  } catch (err) {
    console.error('刷新播放记录/收藏任务启动失败', err);
  }

  return summary;
}
