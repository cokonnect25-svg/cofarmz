"use client";

import { useAuth } from "@/hooks/useAuth";
import { useRouter, useSearchParams } from "next/navigation";
import {
  useEffect,
  useState,
  useRef,
  useCallback,
  type CSSProperties,
} from "react";
import { Suspense } from "react";
import { Heart, MessageCircle, Send, ArrowLeft, X, Trash2 } from "lucide-react";
import { getApiUrl } from "@/lib/api";
import { readCachedReelsFeed, requestReelsFeed, writeCachedReelsFeed } from "@/lib/reels-feed-cache";
import { buildOpenUrl } from "@/lib/deep-link";
import { Capacitor } from "@capacitor/core";
import { Share } from "@capacitor/share";

const SCROLL_KEY = "reels_scrollY";
const INDEX_KEY = "reels_currentIndex";
const REEL_ID_KEY = "reels_currentReelId";
const COLLAPSED_CAPTION_STYLE: CSSProperties = {
  display: "-webkit-box",
  WebkitLineClamp: 2,
  WebkitBoxOrient: "vertical",
  overflow: "hidden",
};

interface Reel {
  id: string;
  user_id: string;
  video_url: string;
  thumbnail_url?: string | null;
  caption: string;
  likes: number;
  comments: number;
  views: number;
  is_liked: boolean;
  is_followed: boolean;
  name: string;
  image: string;
  created_at: string;
}

interface Comment {
  id: string;
  user_id: string;
  comment: string;
  created_at: string;
  name: string;
  image: string;
  parent_comment_id?: string | null;
  likes?: number;
  is_liked?: boolean;
}

const orderCommentsByThread = (comments: Comment[]) => {
  const commentIds = new Set(comments.map((comment) => String(comment.id)));
  const repliesByParent = new Map<string, Comment[]>();

  comments.forEach((comment) => {
    if (
      comment.parent_comment_id == null ||
      !commentIds.has(String(comment.parent_comment_id))
    )
      return;
    const parentId = String(comment.parent_comment_id);
    const replies = repliesByParent.get(parentId) || [];
    replies.push(comment);
    repliesByParent.set(parentId, replies);
  });

  const ordered: Comment[] = [];
  const visited = new Set<string>();
  const addThread = (comment: Comment) => {
    const commentId = String(comment.id);
    if (visited.has(commentId)) return;
    visited.add(commentId);
    ordered.push(comment);
    (repliesByParent.get(commentId) || []).forEach(addThread);
  };

  comments
    .filter(
      (comment) =>
        comment.parent_comment_id == null ||
        !commentIds.has(String(comment.parent_comment_id))
    )
    .forEach(addThread);
  comments.forEach(addThread);
  return ordered;
};

const renderCommentText = (text: string) =>
  text.split(/(@[\p{L}\p{N}_.-]+)/gu).map((part, index) =>
    part.startsWith("@") ? (
      <span key={index} className="font-bold text-green-700">
        {part}
      </span>
    ) : (
      part
    )
  );

interface ProfileListItem {
  id: string;
  name: string;
  image: string;
  role?: string;
  location?: string;
  liked_at?: string;
  viewed_at?: string;
}

function getReelPoster(url?: string | null) {
  if (!url) return undefined;
  const normalized = url.trim().toLowerCase();
  // Older uploads can contain generated placeholder artwork (for example
  // "270 x 480") in thumbnail_url. Let the video render its own first frame.
  if (
    normalized.includes('via.placeholder.com') ||
    normalized.includes('placeholder') ||
    normalized.includes('dummyimage.com') ||
    /(?:^|[\/_-])270(?:x|%20|%C3%97|%20%C3%97%20|[-_])480(?:[\/_?&#.-]|$)/i.test(normalized)
  ) return undefined;
  return url;
}

function ReelCaption({
  caption,
  expanded,
  onToggle,
}: {
  caption: string;
  expanded: boolean;
  onToggle: () => void;
}) {
  const captionRef = useRef<HTMLParagraphElement>(null);
  const [canExpand, setCanExpand] = useState(false);

  const measureCaption = useCallback(() => {
    const captionElement = captionRef.current;
    if (!captionElement) return;

    if (expanded) {
      setCanExpand(true);
      return;
    }

    setCanExpand(captionElement.scrollHeight > captionElement.clientHeight + 1);
  }, [expanded]);

  useEffect(() => {
    measureCaption();
  }, [caption, measureCaption]);

  useEffect(() => {
    const captionElement = captionRef.current;
    if (!captionElement) return;

    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", measureCaption);
      return () => window.removeEventListener("resize", measureCaption);
    }

    const observer = new ResizeObserver(measureCaption);
    observer.observe(captionElement);
    return () => observer.disconnect();
  }, [measureCaption]);

  return (
    <div className="max-w-[85%]">
      <p
        ref={captionRef}
        className="text-[15px] font-bold leading-relaxed drop-shadow-[0_2px_8px_rgba(0,0,0,1)] text-white/95 whitespace-pre-wrap break-words"
        style={expanded ? undefined : COLLAPSED_CAPTION_STYLE}
      >
        {caption}
      </p>
      {canExpand && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onToggle();
          }}
          className="mt-1 text-[14px] font-black text-white/90 underline underline-offset-2 hover:text-green-300"
        >
          {expanded ? "Show less" : "Read more"}
        </button>
      )}
    </div>
  );
}

function ReelsContent() {
  const { user, loading: authLoading } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();
  const [reels, setReels] = useState<Reel[]>([]);
  const [loading, setLoading] = useState(true);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const loadingMoreRef = useRef(false);
  const [likedReels, setLikedReels] = useState<Set<string>>(new Set());
  const [currentReelIndex, setCurrentReelIndex] = useState(0);
  const [showComments, setShowComments] = useState(false);
  const [currentReelComments, setCurrentReelComments] = useState<Comment[]>([]);
  const [commentsLoading, setCommentsLoading] = useState(false);
  const [newComment, setNewComment] = useState("");
  const [postingComment, setPostingComment] = useState(false);
  const [replyTo, setReplyTo] = useState<Comment | null>(null);
  const [followingUsers, setFollowingUsers] = useState<Set<string>>(new Set());
  const [followingLoading, setFollowingLoading] = useState<Set<string>>(
    new Set()
  );
  const [videoErrors, setVideoErrors] = useState<Set<string>>(new Set());
  const [isMuted, setIsMuted] = useState(false);
  const [showHeart, setShowHeart] = useState(false);
  const videosRef = useRef<(HTMLVideoElement | null)[]>([]);
  const scrollContainerRef = useRef<HTMLDivElement>(null);
  const lastTapRef = useRef<number>(0);
  const [videoReady, setVideoReady] = useState<Set<string>>(new Set());
  const [shareToast, setShareToast] = useState<string | null>(null);
  const likingRef = useRef(new Set<string>());
  const viewedReelsRef = useRef<Set<string>>(new Set());
  const [showLikers, setShowLikers] = useState(false);
  const [likers, setLikers] = useState<ProfileListItem[]>([]);
  const [likersLoading, setLikersLoading] = useState(false);
  const [showViewers, setShowViewers] = useState(false);
  const [viewers, setViewers] = useState<ProfileListItem[]>([]);
  const [viewersLoading, setViewersLoading] = useState(false);
  const [expandedCaptions, setExpandedCaptions] = useState<Set<string>>(
    new Set()
  );

  // Refs for scroll restoration
  const pendingScrollRef = useRef<number | null>(null);
  const pendingIndexRef = useRef<number | null>(null);
  const isRestoringRef = useRef(false);

  useEffect(() => {
    if (authLoading) return;

    if (!user) {
      router.push("/login");
      return;
    }

    const fetchReels = async () => {
      try {
        const filterUserId = searchParams.get("userId");
        const cached = readCachedReelsFeed<Reel>(user.id, filterUserId);
        if (cached) {
          setReels(cached.data);
          setNextCursor(cached.nextCursor);
          setHasMore(cached.hasMore);
          setLikedReels(new Set(cached.data.filter((reel) => reel.is_liked).map((reel) => reel.id)));
          setFollowingUsers(new Set(cached.data.filter((reel) => reel.is_followed).map((reel) => reel.user_id)));
          setLoading(false);
        }
        const initialLimit = searchParams.get("reelId") ? 50 : 20;
        const response = await requestReelsFeed(user.id, filterUserId, initialLimit);
        const data = response.data;
        setReels(data);
        setNextCursor(response.nextCursor);
        setHasMore(response.hasMore);
        const likedSet = new Set<string>();
        const followingSet = new Set<string>();
        data.forEach((reel: Reel) => {
          if (reel.is_liked) likedSet.add(reel.id);
          if (reel.is_followed) followingSet.add(reel.user_id);
        });
        setLikedReels(likedSet);
        setFollowingUsers(followingSet);

          // Check for saved scroll position first
          const savedScroll = sessionStorage.getItem(SCROLL_KEY);
          const savedIndex = sessionStorage.getItem(INDEX_KEY);
          const savedReelId = sessionStorage.getItem(REEL_ID_KEY);

          // Clear saved state
          sessionStorage.removeItem(SCROLL_KEY);
          sessionStorage.removeItem(INDEX_KEY);
          sessionStorage.removeItem(REEL_ID_KEY);

          const targetReelId = searchParams.get("reelId");

          if (savedScroll && savedIndex && !targetReelId) {
            // Restoring from profile navigation
            isRestoringRef.current = true;
            const idx = parseInt(savedIndex);
            pendingScrollRef.current = parseInt(savedScroll);
            pendingIndexRef.current = idx;
            setCurrentReelIndex(idx);
          } else if (targetReelId) {
            // Deep link from URL
            const idx = data.findIndex((r: Reel) => r.id === targetReelId);
            if (idx >= 0) {
              setTimeout(() => {
                if (scrollContainerRef.current) {
                  scrollContainerRef.current.scrollTop =
                    idx * scrollContainerRef.current.clientHeight;
                  setCurrentReelIndex(idx);
                }
              }, 100);
            }
          }
      } catch (error) {
        console.error(
          "Error fetching reels:",
          error instanceof Error ? error.message : String(error)
        );
      } finally {
        setLoading(false);
      }
    };

    fetchReels();
  }, [user, authLoading, router, searchParams]);

  // Apply scroll restoration after reels load and videos are ready
  useEffect(() => {
    if (reels.length === 0) return;
    if (pendingScrollRef.current === null || pendingIndexRef.current === null)
      return;

    const targetScroll = pendingScrollRef.current;
    const targetIndex = pendingIndexRef.current;

    pendingScrollRef.current = null;
    pendingIndexRef.current = null;

    // Wait for DOM to settle and videos to initialize
    const attempts = [100, 300, 600, 1000];
    attempts.forEach((delay) => {
      setTimeout(() => {
        if (scrollContainerRef.current) {
          scrollContainerRef.current.scrollTop = targetScroll;
          setCurrentReelIndex(targetIndex);
        }
      }, delay);
    });

    // Release restore lock after max delay
    setTimeout(() => {
      isRestoringRef.current = false;
    }, 1200);
  }, [reels, videoReady]);

  const trackView = useCallback(
    async (reelId: string) => {
      if (viewedReelsRef.current.has(reelId)) return;
      viewedReelsRef.current.add(reelId);

      try {
        const res = await fetch(getApiUrl(`/api/reels/${reelId}/view`), {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-user-id": user?.id || "",
          },
          body: JSON.stringify({ userId: user?.id }),
        });

        if (res.ok) {
          const data = await res.json();
          if (typeof data.views === "number") {
            setReels((prev) =>
              prev.map((reel) =>
                reel.id === reelId ? { ...reel, views: data.views } : reel
              )
            );
          }
        }
      } catch (err) {
        console.error("Failed to track view:", err);
      }
    },
    [user?.id]
  );

  useEffect(() => {
    videosRef.current.forEach((video, idx) => {
      if (!video) return;
      video.muted = isMuted;
      if (idx === currentReelIndex && videoReady.has(reels[idx]?.id)) {
        video.play().catch(() => {});
      } else {
        video.pause();
      }
    });
  }, [currentReelIndex, videoReady, isMuted]);

  const fetchLikers = async (reelId: string) => {
    setLikersLoading(true);
    try {
      const res = await fetch(getApiUrl(`/api/reels/${reelId}/like`));
      if (res.ok) {
        const data = await res.json();
        setLikers(data.likers || []);
      }
    } catch (err) {
      console.error("Error fetching likers:", err);
    } finally {
      setLikersLoading(false);
    }
  };

  const handleShowLikers = (reelId: string) => {
    setShowLikers(true);
    fetchLikers(reelId);
  };

  const fetchViewers = async (reelId: string) => {
    setViewersLoading(true);
    try {
      const res = await fetch(getApiUrl(`/api/reels/${reelId}/view`));
      if (res.ok) {
        const data = await res.json();
        setViewers(data.viewers || []);
        if (typeof data.count === "number") {
          setReels((prev) =>
            prev.map((reel) =>
              reel.id === reelId ? { ...reel, views: data.count } : reel
            )
          );
        }
      } else {
        setViewers([]);
      }
    } catch (err) {
      console.error("Error fetching viewers:", err);
      setViewers([]);
    } finally {
      setViewersLoading(false);
    }
  };

  const handleShowViewers = (reelId: string) => {
    setShowViewers(true);
    fetchViewers(reelId);
  };

  const toggleCaption = (reelId: string) => {
    setExpandedCaptions((prev) => {
      const next = new Set(prev);
      if (next.has(reelId)) {
        next.delete(reelId);
      } else {
        next.add(reelId);
      }
      return next;
    });
  };

  const handleLike = async (reelId: string) => {
    if (!user) return;

    const wasLiked = likedReels.has(reelId);
    if (likingRef.current.has(reelId)) return;
    likingRef.current.add(reelId);

    setLikedReels((prev) => {
      const next = new Set(prev);
      wasLiked ? next.delete(reelId) : next.add(reelId);
      return next;
    });
    setReels((prev) =>
      prev.map((r) =>
        r.id === reelId
          ? { ...r, likes: Math.max(0, Number(r.likes) + (wasLiked ? -1 : 1)) }
          : r
      )
    );

    try {
      const res = await fetch(getApiUrl(`/api/reels/${reelId}/like`), {
        method: "POST",
        headers: { "x-user-id": user.id },
      });
      if (!res.ok) throw new Error("Failed");
      const { liked } = await res.json();
      if (liked === wasLiked) {
        setLikedReels((prev) => {
          const next = new Set(prev);
          wasLiked ? next.add(reelId) : next.delete(reelId);
          return next;
        });
        setReels((prev) =>
          prev.map((r) =>
            r.id === reelId
              ? { ...r, likes: Math.max(0, r.likes + (wasLiked ? 1 : -1)) }
              : r
          )
        );
      }
    } catch {
      setLikedReels((prev) => {
        const next = new Set(prev);
        wasLiked ? next.add(reelId) : next.delete(reelId);
        return next;
      });
      setReels((prev) =>
        prev.map((r) =>
          r.id === reelId
            ? { ...r, likes: Math.max(0, r.likes + (wasLiked ? 1 : -1)) }
            : r
        )
      );
    } finally {
      likingRef.current.delete(reelId);
    }
  };

  const handleFollow = async (e: React.MouseEvent, userId: string) => {
    e.stopPropagation();
    if (!user) return;

    setFollowingLoading((prev) => new Set(prev).add(userId));

    try {
      const isCurrentlyFollowing = followingUsers.has(userId);
      const method = isCurrentlyFollowing ? "DELETE" : "POST";

      const res = await fetch(getApiUrl(`/api/follows`), {
        method,
        headers: {
          "x-user-id": user.id,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ followingId: userId }),
      });

      if (res.ok) {
        setFollowingUsers((prev) => {
          const newSet = new Set(prev);
          if (newSet.has(userId)) {
            newSet.delete(userId);
          } else {
            newSet.add(userId);
          }
          return newSet;
        });

        setReels((prev) =>
          prev.map((reel) =>
            reel.user_id === userId
              ? { ...reel, is_followed: !isCurrentlyFollowing }
              : reel
          )
        );
      }
    } catch (error) {
      console.error(
        "Error toggling follow:",
        error instanceof Error ? error.message : String(error)
      );
    } finally {
      setFollowingLoading((prev) => {
        const newSet = new Set(prev);
        newSet.delete(userId);
        return newSet;
      });
    }
  };

  const fetchComments = async (reelId: string) => {
    setCommentsLoading(true);
    try {
      const res = await fetch(getApiUrl(`/api/reels/${reelId}/comments`), {
        headers: user?.id ? { "x-user-id": user.id } : {},
      });
      if (res.ok) {
        const data = await res.json();
        setCurrentReelComments(data);
      }
    } catch (error) {
      console.error(
        "Error fetching comments:",
        error instanceof Error ? error.message : String(error)
      );
    } finally {
      setCommentsLoading(false);
    }
  };

  const handleOpenComments = (reelId: string) => {
    setShowComments(true);
    fetchComments(reelId);
  };

  const handlePostComment = async () => {
    if (!user || !newComment.trim() || postingComment) return;

    setPostingComment(true);
    try {
      const res = await fetch(
        getApiUrl(`/api/reels/${reels[currentReelIndex].id}/comments`),
        {
          method: "POST",
          headers: {
            "x-user-id": user.id,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            comment: newComment,
            parentCommentId: replyTo?.id || null,
          }),
        }
      );

      if (res.ok) {
        const newCommentData = await res.json();
        setCurrentReelComments((comments) => [
          { ...newCommentData, name: user.name, image: user.image },
          ...comments,
        ]);
        setNewComment("");
        setReplyTo(null);
        setReels((prev) =>
          prev.map((reel) =>
            reel.id === reels[currentReelIndex].id
              ? { ...reel, comments: (reel.comments || 0) + 1 }
              : reel
          )
        );
      }
    } catch (error) {
      console.error(
        "Error posting comment:",
        error instanceof Error ? error.message : String(error)
      );
    } finally {
      setPostingComment(false);
    }
  };

  const handleCommentLike = async (comment: Comment) => {
    if (!user) return;
    const res = await fetch(
      getApiUrl(
        `/api/reels/${reels[currentReelIndex].id}/comments/${comment.id}/like`
      ),
      { method: "POST", headers: { "x-user-id": user.id } }
    );
    if (!res.ok) return;
    const data = await res.json();
    setCurrentReelComments((items) =>
      items.map((item) =>
        item.id === comment.id
          ? { ...item, likes: data.likes, is_liked: data.liked }
          : item
      )
    );
  };

  const beginReply = (comment: Comment) => {
    setReplyTo(comment);
    setNewComment(`@${comment.name.replace(/\s+/g, "")} `);
  };

  const deleteComment = async (comment: Comment) => {
    if (
      !user ||
      comment.user_id !== user.id ||
      !confirm("Delete this comment?")
    )
      return;
    const reelId = reels[currentReelIndex].id;
    const res = await fetch(
      getApiUrl(`/api/reels/${reelId}/comments?commentId=${comment.id}`),
      { method: "DELETE", headers: { "x-user-id": user.id } }
    );
    if (!res.ok) return;
    setCurrentReelComments((items) => {
      const removed = items.filter(
        (item) =>
          item.id === comment.id || item.parent_comment_id === comment.id
      ).length;
      setReels((values) =>
        values.map((reel) =>
          reel.id === reelId
            ? { ...reel, comments: Math.max(0, reel.comments - removed) }
            : reel
        )
      );
      return items.filter(
        (item) =>
          item.id !== comment.id && item.parent_comment_id !== comment.id
      );
    });
    if (replyTo?.id === comment.id) {
      setReplyTo(null);
      setNewComment("");
    }
  };

  const handleShare = async (e: React.MouseEvent, reel: Reel) => {
    e.stopPropagation();

    const shareUrl = buildOpenUrl("/reels", { reelId: reel.id });
    const title = reel.name ? `${reel.name} on CoFarmz` : "CoFarmz Tale";
    const text =
      reel.caption ||
      "Check out this tale on CoFarmz! Tap the link to open CoFarmz app or install it.";

    if (Capacitor.isNativePlatform()) {
      try {
        await Share.share({ title, text, url: shareUrl });
      } catch (err: any) {
        setShareToast(`Error: ${err?.message || "Share failed"}`);
        setTimeout(() => setShareToast(null), 4000);
      }
      return;
    }

    if (
      typeof navigator !== "undefined" &&
      typeof navigator.share === "function"
    ) {
      try {
        await navigator.share({ title, text, url: shareUrl });
        return;
      } catch (err: any) {
        if (err?.name === "AbortError") return;
      }
    }

    try {
      await navigator.clipboard.writeText(shareUrl);
      setShareToast("🔗 Link copied!");
    } catch {
      setShareToast("Sharing not supported");
    }

    setTimeout(() => setShareToast(null), 2000);
  };

  // ✅ SAVE scroll position before navigating to profile
  const saveStateAndNavigateToProfile = (userId: string) => {
    if (scrollContainerRef.current) {
      sessionStorage.setItem(
        SCROLL_KEY,
        scrollContainerRef.current.scrollTop.toString()
      );
      sessionStorage.setItem(INDEX_KEY, currentReelIndex.toString());
      sessionStorage.setItem(REEL_ID_KEY, reels[currentReelIndex]?.id || "");
    }
    router.push(`/farmer-profile?id=${userId}`);
  };

  const loadMoreReels = useCallback(async () => {
    if (!user || !hasMore || !nextCursor || loadingMoreRef.current) return;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    try {
      const filterUserId = searchParams.get("userId");
      const params = new URLSearchParams({ currentUserId: user.id, cursor: nextCursor, limit: "20" });
      if (filterUserId) params.set("userId", filterUserId);
      const response = await fetch(getApiUrl(`/api/reels?${params.toString()}`));
      if (!response.ok) return;
      const page = await response.json();
      const incoming: Reel[] = Array.isArray(page.data) ? page.data : [];
      setReels((current) => {
        const knownIds = new Set(current.map((reel) => reel.id));
        const combined = [...current, ...incoming.filter((reel) => !knownIds.has(reel.id))];
        writeCachedReelsFeed(user.id, { data: combined, nextCursor: page.nextCursor || null, hasMore: Boolean(page.hasMore) }, filterUserId);
        return combined;
      });
      setNextCursor(page.nextCursor || null);
      setHasMore(Boolean(page.hasMore));
    } catch (error) {
      console.error("Failed to load more tales:", error);
    } finally {
      loadingMoreRef.current = false;
      setLoadingMore(false);
    }
  }, [hasMore, nextCursor, searchParams, user]);

  const handleScroll = useCallback(() => {
    if (!scrollContainerRef.current) return;

    const container = scrollContainerRef.current;
    const scrollPosition = container.scrollTop;
    const windowHeight = container.clientHeight;

    const newIndex = Math.round(scrollPosition / windowHeight);
    if (newIndex !== currentReelIndex && newIndex < reels.length) {
      setCurrentReelIndex(newIndex);
    }
    if (newIndex >= reels.length - 3) void loadMoreReels();
  }, [currentReelIndex, loadMoreReels, reels.length]);

  if (authLoading || !user) {
    return (
      <div className="flex items-center justify-center min-h-[100dvh] bg-black">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-green-600"></div>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="fixed inset-0 z-[10020] flex flex-col bg-black text-white animate-reels-enter" aria-label="Loading tales">
        <div className="h-12 shrink-0 border-b border-white/10 px-4 flex items-center gap-3">
          <button onClick={() => router.back()} className="text-white/80 hover:text-white" aria-label="Go back">
            <ArrowLeft className="w-5 h-5" />
          </button>
          <h1 className="text-lg font-bold">Farm Tales</h1>
        </div>
        <div className="relative flex-1 overflow-hidden bg-gradient-to-b from-zinc-900 via-black to-black">
          <div className="absolute inset-x-0 top-0 h-1 bg-white/10 overflow-hidden">
            <div className="h-full w-1/3 bg-rose-500 animate-reels-loading" />
          </div>
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-4">
            <div className="h-12 w-12 rounded-full border border-white/15 bg-white/5 backdrop-blur-sm flex items-center justify-center">
              <div className="h-6 w-6 rounded-full border-2 border-white/25 border-t-white animate-spin" />
            </div>
            <p className="text-sm font-medium text-white/65">Loading tales…</p>
          </div>
          <div className="absolute bottom-6 left-5 right-16 space-y-3 opacity-50">
            <div className="h-3 w-28 rounded-full bg-white/20 animate-pulse" />
            <div className="h-3 w-52 max-w-full rounded-full bg-white/15 animate-pulse" />
            <div className="h-3 w-36 rounded-full bg-white/10 animate-pulse" />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className="fixed inset-0 bg-black flex flex-col animate-reels-enter"
      style={{ zIndex: 10020 }}
    >
      {/* Header */}
      <div className="h-12 bg-black border-b border-gray-700 px-4 flex items-center gap-3 z-40">
        <button
          onClick={() => router.back()}
          className="text-white hover:text-gray-300"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <h1 className="text-lg font-bold text-white">Farm Tales</h1>
      </div>

      {/* Tales feed */}
      {loading && reels.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center gap-4 bg-black" aria-label="Loading tales">
          <div className="h-10 w-10 rounded-full border-4 border-white/20 border-t-white animate-spin" />
          <p className="text-sm font-semibold text-white/70">Loading tales…</p>
        </div>
      ) : reels.length === 0 ? (
        <div className="flex-1 flex items-center justify-center flex-col gap-4">
          <p className="text-gray-400 text-center text-lg font-semibold">
            No tales yet
          </p>
          <p className="text-gray-500 text-center text-sm px-6">
            Follow farmers to see their tales or check back later
          </p>
        </div>
      ) : (
        <div
          ref={scrollContainerRef}
          onScroll={handleScroll}
          className="w-full h-full overflow-y-scroll snap-y snap-mandatory"
          style={{ scrollSnapType: "y mandatory" }}
        >
          {reels.map((reel, idx) => (
            <div
              key={reel.id}
              className="w-full h-full snap-start relative flex-shrink-0 bg-black flex items-center justify-center overflow-hidden"
            >
              {/* Video */}
              {videoErrors.has(reel.id) ? (
                <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-b from-gray-900 to-black">
                  <div className="w-20 h-20 rounded-full bg-white/10 flex items-center justify-center mb-4">
                    <i className="ph ph-video-camera-slash text-4xl text-white/50"></i>
                  </div>
                  <p className="text-white/60 text-sm font-medium">
                    Video unavailable
                  </p>
                  <p className="text-white/30 text-xs mt-1">
                    This video could not be loaded
                  </p>
                </div>
              ) : (
                <div className="relative w-full h-full max-w-sm md:max-w-md lg:max-w-lg mx-auto overflow-hidden shadow-2xl shadow-green-500/10">
                  <video
                    ref={(el) => {
                      videosRef.current[idx] = el;
                      if (el) el.muted = isMuted;
                    }}
                    src={Math.abs(idx - currentReelIndex) <= 1 ? reel.video_url : undefined}
                    poster={getReelPoster(reel.thumbnail_url)}
                    className="w-full h-full object-cover"
                    preload={Math.abs(idx - currentReelIndex) <= 1 ? "metadata" : "none"}
                    playsInline
                    loop
                    onLoadedMetadata={(e) => {
                      const video = e.currentTarget;
                      if (video.duration > 0.1) {
                        video.currentTime = 0.05;
                      }
                    }}
                    onSeeked={(e) => {
                      const video = e.currentTarget;
                      video.pause();
                      setVideoReady((prev) => new Set(prev).add(reel.id));
                      if (idx === currentReelIndex) {
                        video.play().catch(() => {});
                      }
                    }}
                    onPlay={() => {
                      trackView(reel.id);
                    }}
                    onError={() => {
                      setVideoErrors((prev) => new Set(prev).add(reel.id));
                    }}
                    onClick={(e) => {
                      const now = Date.now();
                      const timeSinceLast = now - lastTapRef.current;
                      if (timeSinceLast < 300 && timeSinceLast > 0) {
                        handleLike(reel.id);
                        setShowHeart(true);
                        setTimeout(() => setShowHeart(false), 800);
                      } else {
                        setIsMuted((prev) => !prev);
                      }
                      lastTapRef.current = now;
                    }}
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-transparent to-black/20 pointer-events-none"></div>
                </div>
              )}

              <div className="absolute inset-0 bg-gradient-to-t from-black via-transparent to-transparent pointer-events-none"></div>

              {showHeart && idx === currentReelIndex && (
                <div className="absolute inset-0 flex items-center justify-center pointer-events-none z-20">
                  <Heart className="w-24 h-24 fill-white text-white drop-shadow-2xl animate-ping" />
                </div>
              )}

              <div
                className="absolute left-0 right-16 pr-20 md:px-0 md:pr-0 w-full max-w-sm md:max-w-md lg:max-w-lg mx-auto text-white pointer-events-none z-30"
                style={{ bottom: "calc(env(safe-area-inset-bottom) + 80px)" }}
              >
                <div className="pointer-events-auto flex flex-col gap-4">
                  {/* ✅ SAVE state and navigate to profile */}
                  <div
                    className="flex items-center gap-3 w-fit bg-black/30 backdrop-blur-md px-4 py-2 rounded-2xl border border-white/10 cursor-pointer active:scale-95 transition-all group"
                    onClick={() => saveStateAndNavigateToProfile(reel.user_id)}
                  >
                    <div className="relative">
                      <img
                        src={
                          reel.image ||
                          `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(
                            reel.name || "F"
                          )}&backgroundColor=166534&textColor=ffffff`
                        }
                        alt={reel.name}
                        className="w-12 h-12 rounded-full object-cover border-2 border-emerald-500/50 shadow-lg group-hover:border-white transition-colors"
                      />
                      <div className="absolute -bottom-0.5 -right-0.5 w-4 h-4 bg-emerald-500 border-2 border-black rounded-full"></div>
                    </div>
                    <div className="flex flex-col">
                      <div className="flex items-center gap-1.5">
                        <p className="font-black text-[16px] tracking-tight drop-shadow-md">
                          {reel.name || "CoFarmz User"}
                        </p>
                        <i className="ph-fill ph-check-circle text-blue-400 text-sm"></i>
                      </div>
                      <p className="text-[10px] text-white/70 font-black uppercase tracking-[0.15em] flex items-center gap-1">
                        Visit Profile{" "}
                        <i className="ph-bold ph-caret-right text-[8px] transition-transform group-hover:translate-x-0.5"></i>
                      </p>
                    </div>
                  </div>

                  {reel.caption && (
                    <ReelCaption
                      caption={reel.caption}
                      expanded={expandedCaptions.has(reel.id)}
                      onToggle={() => toggleCaption(reel.id)}
                    />
                  )}
                </div>
              </div>

              <button
                onClick={(e) => {
                  e.stopPropagation();
                  setIsMuted((prev) => !prev);
                }}
                className="absolute top-4 right-4 z-40 w-10 h-10 rounded-full bg-black/50 backdrop-blur-md flex items-center justify-center border border-white/20 active:scale-90 transition-transform"
              >
                {isMuted ? (
                  <i className="ph-fill ph-speaker-slash text-white text-xl" />
                ) : (
                  <i className="ph-fill ph-speaker-high text-white text-xl" />
                )}
              </button>

              <div
                className="absolute right-[max(1.5rem,env(safe-area-inset-right))] md:right-[calc(50%-180px)] lg:right-[calc(50%-230px)] w-16 flex flex-col items-center gap-5 text-white z-30"
                style={{ bottom: "calc(env(safe-area-inset-bottom) + 88px)" }}
              >
                {/* Views */}
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    handleShowViewers(reel.id);
                  }}
                  className="flex w-16 flex-col items-center gap-1 group transition-transform hover:scale-110 active:scale-90"
                >
                  <div className="w-12 h-12 rounded-full bg-black/40 backdrop-blur-xl border border-white/10 flex items-center justify-center shadow-2xl transition-all group-hover:scale-110">
                    <i className="ph-fill ph-eye text-[24px] drop-shadow-xl"></i>
                  </div>
                  <span className="max-w-full text-center text-[11px] font-black drop-shadow-xl tracking-tight uppercase">
                    {reel.views > 999
                      ? `${(reel.views / 1000).toFixed(1)}k`
                      : reel.views || 0}
                  </span>
                </button>

                {/* Mute / Unmute */}
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    setIsMuted((prev) => !prev);
                  }}
                  className="flex w-16 flex-col items-center gap-1 group transition-transform hover:scale-110 active:scale-90"
                >
                  <div className="w-12 h-12 rounded-full bg-black/40 backdrop-blur-xl border border-white/10 flex items-center justify-center shadow-2xl">
                    {isMuted ? (
                      <i className="ph-fill ph-speaker-slash text-[24px] text-white" />
                    ) : (
                      <i className="ph-fill ph-speaker-high text-[24px] text-white" />
                    )}
                  </div>
                  <span className="text-[11px] font-black drop-shadow-xl tracking-tight uppercase">
                    {isMuted ? "Mute" : "Sound"}
                  </span>
                </button>

                <div className="flex w-16 flex-col items-center gap-1">
                  {/* Heart */}
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      handleLike(reel.id);
                    }}
                    className="w-12 h-12 rounded-full backdrop-blur-xl border border-white/10 flex items-center justify-center shadow-2xl transition-all hover:scale-110 active:scale-90 group"
                  >
                    <Heart
                      className={`w-6 h-6 transition-colors duration-300 ${
                        likedReels.has(reel.id)
                          ? "fill-red-500 text-red-500"
                          : "text-white"
                      }`}
                      strokeWidth={2.5}
                    />
                  </button>

                  {/* Count */}
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      handleShowLikers(reel.id);
                    }}
                    className="max-w-full text-center text-[11px] font-black drop-shadow-xl tracking-tight uppercase hover:text-green-400 transition-colors"
                  >
                    {reel.likes > 999
                      ? `${(reel.likes / 1000).toFixed(1)}k`
                      : reel.likes}{" "}
                    {reel.likes === 1 ? "like" : "likes"}
                  </button>
                </div>

                {/* Comments */}
                <button
                  onClick={() => handleOpenComments(reel.id)}
                  className="flex w-16 flex-col items-center gap-1 group transition-transform hover:scale-110 active:scale-90"
                >
                  <div className="w-12 h-12 rounded-full bg-black/40 backdrop-blur-xl border border-white/10 flex items-center justify-center shadow-2xl">
                    <MessageCircle
                      className="w-6 h-6 text-white"
                      strokeWidth={2.5}
                    />
                  </div>
                  <span className="text-[11px] font-black drop-shadow-xl tracking-tight uppercase">
                    {reel.comments}
                  </span>
                </button>

                {/* Share */}
                <button
                  onClick={(e) => handleShare(e, reel)}
                  className="flex w-16 flex-col items-center gap-1 group transition-transform hover:scale-110 active:scale-90"
                >
                  <div className="w-12 h-12 rounded-full bg-black/40 backdrop-blur-xl border border-white/10 flex items-center justify-center shadow-2xl">
                    <Send className="w-6 h-6 text-white" strokeWidth={2.5} />
                  </div>
                  <span className="text-[11px] font-black drop-shadow-xl tracking-tight uppercase">
                    Share
                  </span>
                </button>
              </div>
            </div>
          ))}
          {loadingMore && (
            <div className="fixed bottom-24 left-1/2 z-40 flex -translate-x-1/2 items-center gap-2 rounded-full bg-black/60 px-4 py-2 text-xs font-semibold text-white backdrop-blur">
              <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white" />
              Loading more tales
            </div>
          )}
        </div>
      )}

      {shareToast && (
        <div className="fixed bottom-28 left-1/2 -translate-x-1/2 z-[998] bg-white/90 backdrop-blur text-gray-900 text-sm font-semibold px-5 py-2.5 rounded-full shadow-xl animate-fade-in">
          {shareToast}
        </div>
      )}

      {/* Comments Modal */}
      {showComments && (
        <div
          className="fixed inset-0 z-[999] flex flex-col"
          style={{ paddingBottom: "calc(60px + env(safe-area-inset-bottom))" }}
        >
          <div
            className="flex-1 bg-black/50"
            onClick={() => setShowComments(false)}
          />
          <div
            className="bg-white rounded-t-3xl flex flex-col overflow-hidden"
            style={{ maxHeight: "70vh" }}
          >
            <div className="w-10 h-1 bg-gray-300 rounded-full mx-auto mt-3 mb-1 flex-shrink-0" />
            <div className="flex items-center justify-between px-4 py-3 border-b border-gray-100 flex-shrink-0">
              <h2 className="text-lg font-bold text-gray-900">
                Comments ({currentReelComments.length})
              </h2>
              <button
                onClick={() => setShowComments(false)}
                className="p-1 hover:bg-gray-100 rounded-full transition"
              >
                <X className="w-5 h-5 text-gray-600" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto min-h-0 p-4 space-y-4">
              {commentsLoading ? (
                <div className="flex justify-center py-8">
                  <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-green-600" />
                </div>
              ) : currentReelComments.length === 0 ? (
                <p className="text-center text-gray-400 py-8 text-sm">
                  No comments yet. Be the first!
                </p>
              ) : (
                orderCommentsByThread(currentReelComments).map((comment) => (
                  <div
                    key={comment.id}
                    className={`flex gap-3 ${
                      comment.parent_comment_id
                        ? "ml-10 border-l-2 border-green-100 pl-3"
                        : ""
                    }`}
                  >
                    <button
                      onClick={() =>
                        saveStateAndNavigateToProfile(comment.user_id)
                      }
                      className="flex-shrink-0"
                    >
                      <img
                        src={
                          comment.image ||
                          `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(
                            comment.name || "U"
                          )}&backgroundColor=166534&textColor=ffffff`
                        }
                        alt={comment.name}
                        className="w-8 h-8 rounded-full object-cover"
                      />
                    </button>
                    <div className="flex-1 min-w-0">
                      <button
                        onClick={() =>
                          saveStateAndNavigateToProfile(comment.user_id)
                        }
                        className="font-bold text-sm text-gray-900 hover:text-green-700 transition-colors"
                      >
                        {comment.name}
                      </button>
                      <p className="text-sm text-gray-700 break-words">
                        {renderCommentText(comment.comment)}
                      </p>
                      <div className="mt-1 flex items-center gap-3 text-xs font-semibold text-gray-400">
                        <span>
                          {new Date(comment.created_at).toLocaleDateString()}
                        </span>
                        <button
                          onClick={() => beginReply(comment)}
                          className="hover:text-green-700"
                        >
                          Reply
                        </button>
                        <button
                          onClick={() => handleCommentLike(comment)}
                          className={
                            comment.is_liked
                              ? "text-red-600"
                              : "hover:text-red-600"
                          }
                        >
                          {comment.is_liked ? "Liked" : "Like"}
                          {comment.likes ? ` (${comment.likes})` : ""}
                        </button>
                        {comment.user_id === user?.id && (
                          <button
                            onClick={() => deleteComment(comment)}
                            className="inline-flex items-center gap-1 text-red-500 hover:text-red-700"
                          >
                            <Trash2 className="h-3 w-3" />
                            Delete
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
            {user && (
              <div className="flex-shrink-0 border-t border-gray-100 bg-white px-4 py-3">
                {replyTo && (
                  <div className="mb-2 flex items-center justify-between rounded-xl bg-green-50 px-3 py-2 text-xs text-green-800">
                    <span>
                      Replying to <b>{replyTo.name}</b>
                    </span>
                    <button
                      onClick={() => {
                        setReplyTo(null);
                        setNewComment("");
                      }}
                      aria-label="Cancel reply"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                )}
                <div className="flex gap-2 items-center">
                  <img
                    src={
                      user.image ||
                      `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(
                        user.name || "U"
                      )}&backgroundColor=166534&textColor=ffffff`
                    }
                    alt={user.name}
                    className="w-8 h-8 rounded-full object-cover flex-shrink-0"
                  />
                  <input
                    type="text"
                    value={newComment}
                    onChange={(e) => setNewComment(e.target.value)}
                    placeholder="Add a comment..."
                    onFocus={() => {
                      setTimeout(() => {
                        document.activeElement?.scrollIntoView({
                          behavior: "smooth",
                          block: "nearest",
                        });
                      }, 300);
                    }}
                    className="flex-1 px-4 py-2.5 bg-gray-100 rounded-full text-sm text-gray-900 placeholder-gray-500 focus:outline-none focus:ring-2 focus:ring-green-500"
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !postingComment)
                        handlePostComment();
                    }}
                  />
                  <button
                    onClick={handlePostComment}
                    disabled={!newComment.trim() || postingComment}
                    className="w-9 h-9 rounded-full bg-green-600 flex items-center justify-center disabled:opacity-40 active:scale-90 transition-transform flex-shrink-0"
                  >
                    {postingComment ? (
                      <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    ) : (
                      <Send className="w-4 h-4 text-white" />
                    )}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
      {/* Viewed By Modal */}
      {showViewers && (
        <div
          className="fixed inset-0 z-[999] flex flex-col"
          style={{ paddingBottom: "calc(60px + env(safe-area-inset-bottom))" }}
        >
          <div
            className="flex-1 bg-black/50"
            onClick={() => setShowViewers(false)}
          />
          <div
            className="bg-white rounded-t-3xl flex flex-col overflow-hidden"
            style={{ maxHeight: "70vh" }}
          >
            <div className="w-10 h-1 bg-gray-300 rounded-full mx-auto mt-3 mb-1 flex-shrink-0" />
            <div className="flex items-center justify-between px-4 py-3 border-b border-gray-100 flex-shrink-0">
              <h2 className="text-lg font-bold text-gray-900">
                Viewed by {viewers.length > 0 ? `(${viewers.length})` : ""}
              </h2>
              <button
                onClick={() => setShowViewers(false)}
                className="p-1 hover:bg-gray-100 rounded-full transition"
              >
                <X className="w-5 h-5 text-gray-600" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto min-h-0 p-4 space-y-4">
              {viewersLoading ? (
                <div className="flex justify-center py-8">
                  <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-green-600" />
                </div>
              ) : viewers.length === 0 ? (
                <p className="text-center text-gray-400 py-8 text-sm">
                  No profile views recorded yet.
                </p>
              ) : (
                viewers.map((viewer) => (
                  <div key={viewer.id} className="flex items-center gap-3">
                    <button
                      onClick={() => {
                        setShowViewers(false);
                        saveStateAndNavigateToProfile(viewer.id);
                      }}
                      className="flex-shrink-0"
                    >
                      <img
                        src={
                          viewer.image ||
                          `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(
                            viewer.name || "U"
                          )}&backgroundColor=166534&textColor=ffffff`
                        }
                        alt={viewer.name}
                        className="w-10 h-10 rounded-full object-cover"
                      />
                    </button>
                    <div className="flex-1 min-w-0">
                      <button
                        onClick={() => {
                          setShowViewers(false);
                          saveStateAndNavigateToProfile(viewer.id);
                        }}
                        className="font-bold text-sm text-gray-900 hover:text-green-700 transition-colors block truncate"
                      >
                        {viewer.name}
                      </button>
                      {viewer.role && (
                        <p className="text-xs text-gray-500">{viewer.role}</p>
                      )}
                      {viewer.location && (
                        <p className="text-xs text-gray-400 truncate">
                          {viewer.location}
                        </p>
                      )}
                      {viewer.viewed_at && (
                        <p className="text-[11px] text-gray-400 mt-0.5">
                          Viewed{" "}
                          {new Date(viewer.viewed_at).toLocaleDateString(
                            "en-IN",
                            {
                              day: "numeric",
                              month: "short",
                              hour: "2-digit",
                              minute: "2-digit",
                            }
                          )}
                        </p>
                      )}
                    </div>
                    <button
                      onClick={() => {
                        setShowViewers(false);
                        saveStateAndNavigateToProfile(viewer.id);
                      }}
                      className="px-4 py-1.5 rounded-full bg-green-600 text-white text-xs font-bold hover:bg-green-700 transition"
                    >
                      View
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Liked By Modal */}
      {showLikers && (
        <div
          className="fixed inset-0 z-[999] flex flex-col"
          style={{ paddingBottom: "calc(60px + env(safe-area-inset-bottom))" }}
        >
          <div
            className="flex-1 bg-black/50"
            onClick={() => setShowLikers(false)}
          />
          <div
            className="bg-white rounded-t-3xl flex flex-col overflow-hidden"
            style={{ maxHeight: "70vh" }}
          >
            <div className="w-10 h-1 bg-gray-300 rounded-full mx-auto mt-3 mb-1 flex-shrink-0" />
            <div className="flex items-center justify-between px-4 py-3 border-b border-gray-100 flex-shrink-0">
              <h2 className="text-lg font-bold text-gray-900">Liked by</h2>
              <button
                onClick={() => setShowLikers(false)}
                className="p-1 hover:bg-gray-100 rounded-full transition"
              >
                <X className="w-5 h-5 text-gray-600" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto min-h-0 p-4 space-y-4">
              {likersLoading ? (
                <div className="flex justify-center py-8">
                  <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-green-600" />
                </div>
              ) : likers.length === 0 ? (
                <p className="text-center text-gray-400 py-8 text-sm">
                  No likes yet. Be the first!
                </p>
              ) : (
                likers.map((liker) => (
                  <div key={liker.id} className="flex items-center gap-3">
                    <button
                      onClick={() => {
                        setShowLikers(false);
                        saveStateAndNavigateToProfile(liker.id);
                      }}
                      className="flex-shrink-0"
                    >
                      <img
                        src={
                          liker.image ||
                          `https://api.dicebear.com/7.x/initials/svg?seed=${encodeURIComponent(
                            liker.name || "U"
                          )}&backgroundColor=166534&textColor=ffffff`
                        }
                        alt={liker.name}
                        className="w-10 h-10 rounded-full object-cover"
                      />
                    </button>
                    <div className="flex-1 min-w-0">
                      <button
                        onClick={() => {
                          setShowLikers(false);
                          saveStateAndNavigateToProfile(liker.id);
                        }}
                        className="font-bold text-sm text-gray-900 hover:text-green-700 transition-colors block"
                      >
                        {liker.name}
                      </button>
                      {liker.role && (
                        <p className="text-xs text-gray-500">{liker.role}</p>
                      )}
                      {liker.location && (
                        <p className="text-xs text-gray-400">
                          {liker.location}
                        </p>
                      )}
                    </div>
                    {liker.id !== user?.id && (
                      <button
                        onClick={() => {
                          setShowLikers(false);
                          router.push(`/farmer-profile?id=${liker.id}`);
                        }}
                        className="px-4 py-1.5 rounded-full bg-green-600 text-white text-xs font-bold hover:bg-green-700 transition"
                      >
                        View
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function ReelsPage() {
  return (
    <Suspense
      fallback={
        <div className="flex items-center justify-center min-h-[100dvh] bg-black">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-green-600"></div>
        </div>
      }
    >
      <ReelsContent />
    </Suspense>
  );
}
