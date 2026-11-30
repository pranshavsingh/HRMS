import { useEffect, useState } from "react";
import { parseCoords, ResolvedLocation, reverseGeocode } from "../services/locationService";

export type GeocodeHookStatus = "missing" | "invalid" | "loading" | "resolved" | "unavailable";

export function useReverseGeocode(
  latitude: number | string | null | undefined,
  longitude: number | string | null | undefined
): { status: GeocodeHookStatus; location: ResolvedLocation | null } {
  const parsed = parseCoords(latitude, longitude);
  const isValid = parsed.status === "valid";
  const validKey = isValid ? parsed.key : null;
  const validLat = isValid ? parsed.lat : null;
  const validLng = isValid ? parsed.lng : null;

  const [resolvedState, setResolvedState] = useState<{
    key: string;
    status: "resolved" | "unavailable";
    location: ResolvedLocation | null;
  } | null>(null);

  useEffect(() => {
    if (!validKey || validLat === null || validLng === null) return;
    let active = true;

    reverseGeocode(validLat, validLng).then((res) => {
      if (!active) return;
      if (res.status === "resolved" && res.data?.formatted_address) {
        setResolvedState({ key: validKey, status: "resolved", location: res.data });
      } else {
        setResolvedState({ key: validKey, status: "unavailable", location: res.data || null });
      }
    });

    return () => {
      active = false;
    };
  }, [validKey, validLat, validLng]);

  if (parsed.status === "missing") return { status: "missing", location: null };
  if (parsed.status === "invalid") return { status: "invalid", location: null };
  if (resolvedState && resolvedState.key === parsed.key) {
    return { status: resolvedState.status, location: resolvedState.location };
  }
  return { status: "loading", location: null };
}
