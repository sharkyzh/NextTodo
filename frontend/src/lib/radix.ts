const SONNER_SELECTOR = "[data-sonner-toaster], [data-sonner-toast]";

export function isSonnerToastTarget(target: EventTarget | null): boolean {
  return target instanceof Element && Boolean(target.closest(SONNER_SELECTOR));
}

export function isSonnerToastEvent(event: Event): boolean {
  if (isSonnerToastTarget(event.target)) {
    return true;
  }
  const detail = (event as CustomEvent<{ originalEvent?: Event }>).detail;
  if (
    detail?.originalEvent &&
    isSonnerToastTarget(detail.originalEvent.target)
  ) {
    return true;
  }
  return false;
}
