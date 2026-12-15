import type { VariantProps } from "class-variance-authority"
import { cva } from "class-variance-authority"

export { default as Button } from "./Button.vue"

/**
 * Unified button geometry: one size across the whole console.
 *
 * Every text button is 32px tall (`h-8`, px-3, gap-1.5, text-sm) and every
 * icon button is a 32px square (`size-8`), matching the h-8 select triggers
 * and the compact ledger density of the design system. The size keys stay so
 * existing call sites (`size="sm"`, `size="icon"`, …) keep working and
 * type-checking; text and icon keys now resolve to the same geometry.
 * `Button.vue` renders `data-size`, so the semantic key survives in the DOM.
 */
const TEXT_BUTTON_SIZE = "h-8 gap-1.5 px-3 has-[>svg]:px-2.5"
const ICON_BUTTON_SIZE = "size-8"

export const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium transition-all disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg:not([class*='size-'])]:size-4 shrink-0 [&_svg]:shrink-0 outline-none focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-3 aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive",
  {
    variants: {
      variant: {
        default:
          "bg-primary text-primary-foreground hover:bg-primary/90",
        destructive:
          "bg-destructive text-white hover:bg-destructive/90 focus-visible:ring-destructive/20 dark:focus-visible:ring-destructive/40 dark:bg-destructive/60",
        outline:
          "border bg-background shadow-xs hover:bg-accent hover:text-accent-foreground dark:bg-input/30 dark:border-input dark:hover:bg-input/50",
        secondary:
          "bg-secondary text-secondary-foreground hover:bg-secondary/80",
        ghost:
          "hover:bg-accent hover:text-accent-foreground dark:hover:bg-accent/50",
        link: "text-primary underline-offset-4 hover:underline",
      },
      size: {
        "default": TEXT_BUTTON_SIZE,
        "xs": TEXT_BUTTON_SIZE,
        "sm": TEXT_BUTTON_SIZE,
        "lg": TEXT_BUTTON_SIZE,
        "icon": ICON_BUTTON_SIZE,
        "icon-xs": ICON_BUTTON_SIZE,
        "icon-sm": ICON_BUTTON_SIZE,
        "icon-lg": ICON_BUTTON_SIZE,
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
)
export type ButtonVariants = VariantProps<typeof buttonVariants>
