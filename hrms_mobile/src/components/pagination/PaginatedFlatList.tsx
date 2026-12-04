import React from "react";
import { FlatList, FlatListProps, RefreshControl, View } from "react-native";
import { SkeletonList } from "../Skeleton";
import ListEmptyState from "./ListEmptyState";
import ListErrorState from "./ListErrorState";
import ListFooterLoader from "./ListFooterLoader";

interface PaginatedFlatListProps<T> extends Omit<FlatListProps<T>, "data" | "refreshControl"> {
  items: T[];
  loading: boolean;
  refreshing: boolean;
  loadingMore: boolean;
  hasMore: boolean;
  error?: string;
  onRefresh: () => void;
  onLoadMore: () => void;
  onRetry?: () => void;
  emptyTitle?: string;
  emptySubtitle?: string;
  renderLoading?: () => React.ReactNode;
}

export default function PaginatedFlatList<T>({
  items,
  loading,
  refreshing,
  loadingMore,
  hasMore,
  error,
  onRefresh,
  onLoadMore,
  onRetry,
  emptyTitle,
  emptySubtitle,
  renderLoading,
  contentContainerStyle,
  ...rest
}: PaginatedFlatListProps<T>) {
  const renderSkeleton = () => (
    <View style={{ paddingTop: 6 }}>
      {renderLoading ? renderLoading() : <SkeletonList count={4} hasAvatar lines={2} />}
    </View>
  );

  return (
    <FlatList
      data={items}
      onEndReached={onLoadMore}
      onEndReachedThreshold={0.4}
      initialNumToRender={10}
      maxToRenderPerBatch={10}
      windowSize={7}
      removeClippedSubviews
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor="#2457D6" />
      }
      contentContainerStyle={[{ paddingBottom: 28 }, contentContainerStyle]}
      ListEmptyComponent={
        loading ? (
          renderSkeleton()
        ) : error ? (
          <ListErrorState message={error} onRetry={onRetry} />
        ) : (
          <ListEmptyState title={emptyTitle} subtitle={emptySubtitle} />
        )
      }
      ListFooterComponent={
        <ListFooterLoader
          loadingMore={loadingMore}
          hasMore={hasMore}
          itemCount={items.length}
          error={error}
          onRetry={onRetry}
        />
      }
      {...rest}
    />
  );
}
