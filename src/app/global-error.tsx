'use client';

/**
 * 根级错误边界：layout 本身抛错时兜底。
 * 这一层必须自带 <html>/<body>，且不依赖任何全局 Provider。
 */
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang='zh-CN'>
      <body
        style={{
          margin: 0,
          minHeight: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: '#0a0a0a',
          color: '#fff',
          fontFamily:
            'system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
        }}
      >
        <div style={{ maxWidth: 420, padding: 24, textAlign: 'center' }}>
          <h2 style={{ fontSize: 20, marginBottom: 12 }}>应用发生异常</h2>
          <p style={{ fontSize: 14, color: '#9ca3af', marginBottom: 20 }}>
            {error?.message || '未知错误'}
          </p>
          <button
            onClick={reset}
            style={{
              padding: '8px 20px',
              borderRadius: 8,
              border: '1px solid #374151',
              background: '#111',
              color: '#fff',
              cursor: 'pointer',
            }}
          >
            重新加载
          </button>
        </div>
      </body>
    </html>
  );
}
