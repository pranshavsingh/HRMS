import React, { useEffect, useState } from "react";
import { AccessibilityInfo, Animated, StyleSheet, View, ViewStyle } from "react-native";

interface SkeletonProps {
  width?: number | `${number}%` | "auto";
  height?: number;
  borderRadius?: number;
  dark?: boolean;
  style?: ViewStyle | ViewStyle[];
}

export function Skeleton({
  width = "100%",
  height = 14,
  borderRadius = 8,
  dark = false,
  style,
}: SkeletonProps) {
  const [opacity] = useState(() => new Animated.Value(0.55));
  const [reduceMotion, setReduceMotion] = useState(false);

  useEffect(() => {
    let active = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => {
        if (active) setReduceMotion(Boolean(enabled));
      })
      .catch(() => {});

    const sub = AccessibilityInfo.addEventListener?.("reduceMotionChanged", (enabled) => {
      if (active) setReduceMotion(Boolean(enabled));
    });

    return () => {
      active = false;
      sub?.remove?.();
    };
  }, []);

  useEffect(() => {
    if (reduceMotion) {
      opacity.setValue(0.7);
      return;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(opacity, { toValue: 1, duration: 750, useNativeDriver: true }),
        Animated.timing(opacity, { toValue: 0.45, duration: 750, useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [opacity, reduceMotion]);

  return (
    <Animated.View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[
        {
          width,
          height,
          borderRadius,
          backgroundColor: dark ? "#1E293B" : "#E2E8F0",
          opacity,
        },
        style,
      ]}
    />
  );
}

export function SkeletonText({
  lines = 3,
  lastLineWidth = "65%",
  lineHeight = 12,
  gap = 8,
  dark = false,
}: {
  lines?: number;
  lastLineWidth?: `${number}%` | number;
  lineHeight?: number;
  gap?: number;
  dark?: boolean;
}) {
  return (
    <View style={{ gap }}>
      {Array.from({ length: lines }).map((_, idx) => {
        const isLast = lines > 1 && idx === lines - 1;
        return (
          <Skeleton
            key={idx}
            dark={dark}
            height={lineHeight}
            width={isLast ? lastLineWidth : "100%"}
          />
        );
      })}
    </View>
  );
}

export function SkeletonAvatar({
  size = 42,
  shape = "circle",
  dark = false,
}: {
  size?: number;
  shape?: "circle" | "rounded";
  dark?: boolean;
}) {
  return (
    <Skeleton
      dark={dark}
      width={size}
      height={size}
      borderRadius={shape === "circle" ? size / 2 : 12}
    />
  );
}

export function SkeletonButton({
  width = 110,
  height = 38,
  dark = false,
}: {
  width?: number | `${number}%`;
  height?: number;
  dark?: boolean;
}) {
  return <Skeleton dark={dark} width={width} height={height} borderRadius={12} />;
}

export function SkeletonStatCard({ dark = false, style }: { dark?: boolean; style?: ViewStyle }) {
  return (
    <View style={[styles.card, dark && styles.cardDark, style]}>
      <View style={{ flex: 1, gap: 8 }}>
        <Skeleton dark={dark} width="55%" height={11} />
        <Skeleton dark={dark} width="40%" height={22} />
        <Skeleton dark={dark} width="75%" height={10} />
      </View>
      <SkeletonAvatar dark={dark} size={36} shape="rounded" />
    </View>
  );
}

export function SkeletonCard({
  hasAvatar = false,
  lines = 2,
  hasActions = false,
  dark = false,
  style,
}: {
  hasAvatar?: boolean;
  lines?: number;
  hasActions?: boolean;
  dark?: boolean;
  style?: ViewStyle;
}) {
  return (
    <View style={[styles.cardBlock, dark && styles.cardDark, style]}>
      <View style={styles.row}>
        {hasAvatar && <SkeletonAvatar dark={dark} size={40} />}
        <View style={{ flex: 1, gap: 7 }}>
          <Skeleton dark={dark} width="60%" height={14} />
          <Skeleton dark={dark} width="38%" height={11} />
        </View>
      </View>
      {lines > 0 && <SkeletonText dark={dark} lines={lines} />}
      {hasActions && (
        <View style={[styles.row, { marginTop: 4 }]}>
          <SkeletonButton dark={dark} width={96} height={34} />
          <SkeletonButton dark={dark} width={88} height={34} />
        </View>
      )}
    </View>
  );
}

export function SkeletonList({
  count = 4,
  hasAvatar = true,
  hasActions = false,
  lines = 2,
  dark = false,
}: {
  count?: number;
  hasAvatar?: boolean;
  hasActions?: boolean;
  lines?: number;
  dark?: boolean;
}) {
  return (
    <View style={{ gap: 12 }} accessibilityLiveRegion="polite">
      {Array.from({ length: count }).map((_, idx) => (
        <SkeletonCard
          key={idx}
          dark={dark}
          hasAvatar={hasAvatar}
          lines={lines}
          hasActions={hasActions}
        />
      ))}
    </View>
  );
}

export function SkeletonDashboard({ dark = false }: { dark?: boolean }) {
  return (
    <View style={styles.container} accessibilityLiveRegion="polite">
      <View style={[styles.heroCard, dark && styles.cardDark]}>
        <Skeleton dark={dark} width="35%" height={11} />
        <Skeleton dark={dark} width="70%" height={20} />
        <Skeleton dark={dark} width="90%" height={12} />
      </View>
      <View style={styles.grid2}>
        <SkeletonStatCard dark={dark} style={{ flex: 1 }} />
        <SkeletonStatCard dark={dark} style={{ flex: 1 }} />
      </View>
      <View style={styles.grid2}>
        <SkeletonStatCard dark={dark} style={{ flex: 1 }} />
        <SkeletonStatCard dark={dark} style={{ flex: 1 }} />
      </View>
      <SkeletonList count={3} hasAvatar lines={2} dark={dark} />
    </View>
  );
}

export function SkeletonCalendar({ rows = 5, dark = false }: { rows?: number; dark?: boolean }) {
  return (
    <View style={[styles.cardBlock, dark && styles.cardDark]} accessibilityLiveRegion="polite">
      <View style={styles.rowBetween}>
        <Skeleton dark={dark} width={32} height={32} borderRadius={10} />
        <Skeleton dark={dark} width={130} height={16} />
        <Skeleton dark={dark} width={32} height={32} borderRadius={10} />
      </View>
      <View style={{ gap: 10, marginTop: 8 }}>
        {Array.from({ length: rows }).map((_, r) => (
          <View key={r} style={styles.rowBetween}>
            {Array.from({ length: 7 }).map((__, c) => (
              <Skeleton key={c} dark={dark} width={36} height={36} borderRadius={10} />
            ))}
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    padding: 16,
    gap: 14,
  },
  card: {
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    padding: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  cardBlock: {
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    padding: 16,
    gap: 12,
  },
  heroCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 18,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    padding: 18,
    gap: 10,
  },
  cardDark: {
    backgroundColor: "#0F172A",
    borderColor: "#1E293B",
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  rowBetween: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  grid2: {
    flexDirection: "row",
    gap: 12,
  },
});
