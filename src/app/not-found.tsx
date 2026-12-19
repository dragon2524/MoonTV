import Link from 'next/link';

/** 404 兜底：未匹配路由时给出返回入口，避免默认白页 */
export default function NotFound() {
  return (
    <div className='flex min-h-[70vh] flex-col items-center justify-center px-6 text-center'>
      <p className='mb-2 text-sm font-medium text-blue-500'>404</p>
      <h2 className='mb-3 text-2xl font-bold text-gray-900 dark:text-white'>
        页面不存在
      </h2>
      <p className='mb-6 text-sm text-gray-600 dark:text-gray-400'>
        链接可能已失效，或内容已被移除。
      </p>
      <Link
        href='/'
        className='rounded-lg bg-blue-600 px-5 py-2 text-sm font-medium text-white transition-colors hover:bg-blue-700'
      >
        返回首页
      </Link>
    </div>
  );
}
