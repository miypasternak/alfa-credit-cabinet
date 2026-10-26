import { Toaster as Sonner, type ToasterProps } from 'sonner';

export function Toaster(props: ToasterProps) {
  return (
    <Sonner
      position="bottom-right"
      offset={{ bottom: 24, right: 24 }}
      mobileOffset={{ bottom: 84 }}
      richColors
      closeButton
      toastOptions={{ classNames: { toast: 'rounded-xl! font-sans!' } }}
      {...props}
    />
  );
}
