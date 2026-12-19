/* eslint-disable no-console */
'use client';

import { useEffect } from 'react';

/**
 * 路由级错误边界：接口或渲染异常时给出可恢复的降级界面，
 * 避免整页白屏（App Router 会用最近的一层 error.tsx 包裹出错的页面）。
 */
export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error('页面渲染出错:', error);
  }, [error]);

  return (
    <div className='flex min-h-[70vh] flex-col items-center justify-center px-6 text-center'>
      <div className='w-full max-w-md rounded-2xl border border-gray-200 bg-white/80 p-8 shadow-lg backdrop-blur dark:border-gray-700 dark:bg-gray-900/80'>
        <h2 className='mb-3 text-xl font-bold text-gray-900 dark:text-white'>
          页面加载失败
        </h2>
        <p className='mb-6 text-sm text-gray-600 dark:text-gray-400'>
          可能是网络波动或数据源暂时不可用，请重试。
        </p>
        <div className='flex flex-col gap-3 sm:flex-row sm:justify-center'>
          <button
            onClick={reset}
            className='rounded-lg bg-blue-600 px-5 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500'
          >
            重试
          </button>
          <a
            href='/'
            className='rounded-lg border border-gray-300 px-5 py-2 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-100 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-800'
          >
            返回首页
          </a>
        </div>
      </div>
    </div>
  );
}
