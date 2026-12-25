import React, { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Download, Maximize2, Minimize2, X } from 'lucide-react';
import type { ImageAttachment } from '../types';

export const ImageLightboxModal: React.FC<{
  images: ImageAttachment[];
  initialIndex?: number;
  onClose: () => void;
}> = ({ images, initialIndex = 0, onClose }) => {
  const [index, setIndex] = useState(Math.min(Math.max(0, initialIndex), Math.max(0, images.length - 1)));
  const [actualSize, setActualSize] = useState(false);

  const current = images[index];

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowLeft' && images.length > 1) {
        e.preventDefault();
        setIndex((i) => (i - 1 + images.length) % images.length);
      } else if (e.key === 'ArrowRight' && images.length > 1) {
        e.preventDefault();
        setIndex((i) => (i + 1) % images.length);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [images.length, onClose]);

  if (!current) return null;

  const handleDownload = () => {
    const a = document.createElement('a');
    a.href = current.dataUrl;
    a.download = current.name || 'image.png';
    a.click();
  };

  return (
    <div
      className="fixed inset-0 z-[100] flex flex-col items-center justify-center p-6"
      style={{
        backgroundColor: 'rgba(10, 12, 16, 0.78)',
        backdropFilter: 'blur(14px)',
        WebkitBackdropFilter: 'blur(14px)'
      }}
      onClick={onClose}
    >
      {/* Top Floating Toolbar */}
      <div
        className="mb-4 flex w-full max-w-4xl items-center justify-between rounded-full px-4 py-2 text-white"
        style={{
          backgroundColor: 'rgba(24, 24, 28, 0.78)',
          border: '1px solid rgba(255, 255, 255, 0.14)'
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex min-w-0 items-center gap-2.5 text-[12.5px]">
          <span className="truncate font-medium">{current.name || '图片预览'}</span>
          {images.length > 1 && (
            <span className="tabular-nums rounded-full bg-white/10 px-2 py-0.5 text-[11px] text-white/75">
              {index + 1} / {images.length}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            title={actualSize ? '适应窗口' : '1:1 原图尺寸'}
            onClick={() => setActualSize((v) => !v)}
            className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11.5px] text-white/85 transition hover:bg-white/15"
          >
            {actualSize ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
            <span>{actualSize ? '适应窗口' : '1:1 原图'}</span>
          </button>
          <button
            type="button"
            title="下载图片"
            onClick={handleDownload}
            className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11.5px] text-white/85 transition hover:bg-white/15"
          >
            <Download className="h-3.5 w-3.5" />
            <span>保存</span>
          </button>
          <button
            type="button"
            title="关闭 (Esc)"
            onClick={onClose}
            className="ml-1 flex h-7 w-7 items-center justify-center rounded-full text-white/85 transition hover:bg-white/15"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Main Image Stage */}
      <div
        className="relative flex min-h-0 max-w-[92vw] flex-1 items-center justify-center overflow-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {images.length > 1 && (
          <button
            type="button"
            title="上一张"
            onClick={() => setIndex((i) => (i - 1 + images.length) % images.length)}
            className="fixed left-6 top-1/2 z-10 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full text-white transition hover:bg-white/20"
            style={{
              backgroundColor: 'rgba(24, 24, 28, 0.72)',
              border: '1px solid rgba(255, 255, 255, 0.16)'
            }}
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
        )}

        <img
          src={current.dataUrl}
          alt={current.name}
          onClick={() => setActualSize((v) => !v)}
          className={`rounded-2xl shadow-2xl transition-all ${
            actualSize
              ? 'max-h-none max-w-none cursor-zoom-out'
              : 'max-h-[80vh] max-w-[86vw] cursor-zoom-in object-contain'
          }`}
          style={{ border: '1px solid rgba(255, 255, 255, 0.14)' }}
        />

        {images.length > 1 && (
          <button
            type="button"
            title="下一张"
            onClick={() => setIndex((i) => (i + 1) % images.length)}
            className="fixed right-6 top-1/2 z-10 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full text-white transition hover:bg-white/20"
            style={{
              backgroundColor: 'rgba(24, 24, 28, 0.72)',
              border: '1px solid rgba(255, 255, 255, 0.16)'
            }}
          >
            <ChevronRight className="h-5 w-5" />
          </button>
        )}
      </div>
    </div>
  );
};
