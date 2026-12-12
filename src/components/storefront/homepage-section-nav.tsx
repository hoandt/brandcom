"use client"

import { ArrowDown, ArrowUp } from "lucide-react"
import { useTranslations } from "next-intl"
import { useEffect, useLayoutEffect, useState } from "react"
import styles from "./homepage-section-nav.module.css"

const sections = [
  { id: "home-reels", title: "reels" },
  { id: "home-hero", title: "hero" },
] as const

export function HomepageSectionNav() {
  const t = useTranslations("Homepage.sections")
  const [current, setCurrent] = useState<number | null>(null)

  useLayoutEffect(() => {
    if (window.location.hash) return
    const firstSection = document.getElementById(sections[0].id)
    if (!firstSection) return

    window.history.replaceState(window.history.state, "", `#${firstSection.id}`)
    firstSection.scrollIntoView({ behavior: "instant", block: "start" })
  }, [])

  useEffect(() => {
    const reels = document.getElementById("home-reels")
    if (!reels) return

    const fullscreen = window.matchMedia("(min-width: 768px)")
    const snapReels = () => {
      if (!fullscreen.matches) return

      const { top, height } = reels.getBoundingClientRect()
      const scrolled = -top
      if (scrolled <= 1 || scrolled >= height / 2) return
      if (document.querySelector('[data-slot="dialog-content"][data-open], [data-slot="sheet-content"][data-open]')) return

      reels.scrollIntoView({ block: "start" })
    }

    if ("onscrollend" in document) {
      document.addEventListener("scrollend", snapReels)
      return () => document.removeEventListener("scrollend", snapReels)
    }

    let timer: number | undefined
    function onScroll() {
      window.clearTimeout(timer)
      timer = window.setTimeout(snapReels, 150)
    }

    window.addEventListener("scroll", onScroll, { passive: true })
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener("scroll", onScroll)
    }
  }, [])

  useEffect(() => {
    const reels = document.getElementById(sections[0].id)
    const hero = document.querySelector("[data-homepage-hero-banner]")
    if (!reels || !hero) return

    let frame = 0

    const update = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const marker = Math.min(128, window.innerHeight * 0.22)
        const heroBounds = hero.getBoundingClientRect()
        const reelBounds = reels.getBoundingClientRect()

        if (heroBounds.top <= marker && heroBounds.bottom > marker) {
          setCurrent(1)
        } else if (reelBounds.top < window.innerHeight && reelBounds.bottom > marker) {
          setCurrent(0)
        } else {
          setCurrent(null)
        }
      })
    }

    const observer = new ResizeObserver(update)
    observer.observe(reels)
    observer.observe(hero)
    window.addEventListener("scroll", update, { passive: true })
    window.addEventListener("resize", update)
    update()
    return () => {
      observer.disconnect()
      cancelAnimationFrame(frame)
      window.removeEventListener("scroll", update)
      window.removeEventListener("resize", update)
    }
  }, [])

  if (current === null) return null

  const previous = sections[current - 1]
  const next = sections[current + 1]

  return (
    <nav aria-label={t("navigation")} className={styles.nav} data-homepage-section-nav>
      {previous
        ? <a className={styles.arrow} href={`#${previous.id}`} title={t("previous", { section: t(previous.title) })}
            aria-label={t("previous", { section: t(previous.title) })}><ArrowUp size={17} aria-hidden /></a>
        : <span className={styles.arrow} aria-hidden><ArrowUp size={17} /></span>}
      <span className={styles.section}>
        <span className={styles.progress} aria-hidden>
          {sections.map(({ id }, index) => <span key={id} data-active={index === current || undefined} />)}
        </span>
        <span className="truncate" aria-current="location">{t(sections[current].title)}</span>
      </span>
      {next
        ? <a className={styles.arrow} href={`#${next.id}`} title={t("next", { section: t(next.title) })}
            aria-label={t("next", { section: t(next.title) })}><ArrowDown size={17} aria-hidden /></a>
        : <span className={styles.arrow} aria-hidden><ArrowDown size={17} /></span>}
    </nav>
  )
}
