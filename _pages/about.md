---
permalink: /
layout: home
description: "Harry Zhang — MPhil student at HKUST(GZ), researching humanoid robotics, vision-language-action models, and world models."
author_profile: false
---

{% assign managed = site.data.homepage.managed %}
{% assign profile = managed.profile %}
{% assign name = profile.name | default: site.name %}
{% assign hero_desktop = profile.heroDesktop | default: '/images/harry-evening-lab.webp' %}
{% assign hero_mobile = profile.heroMobile | default: '/images/harry-evening-lab-mobile.webp' %}
{% assign desktop_prefix = hero_desktop | slice: 0, 1 %}
{% assign mobile_prefix = hero_mobile | slice: 0, 1 %}
{% if desktop_prefix == '/' %}{% assign hero_desktop = hero_desktop | relative_url %}{% endif %}
{% if mobile_prefix == '/' %}{% assign hero_mobile = hero_mobile | relative_url %}{% endif %}

<section id="top" class="scene" aria-labelledby="home-title">
  <picture class="scene-art" aria-hidden="true">
    <source media="(max-width: 700px), (max-aspect-ratio: 1/1)" srcset="{{ hero_mobile | escape }}">
    <img src="{{ hero_desktop | escape }}" alt="" width="1672" height="941" fetchpriority="high">
  </picture>
  <div class="scene-copy">
    <h1 id="home-title">{{ name | escape }}</h1>
    <p class="scene-subtitle">{{ profile.headline | default: 'Robotics & Embodied AI' | escape }}</p>
    <nav class="scene-nav" aria-label="Main navigation">
      <a href="#about">About</a>
      {% if managed == nil or profile.resume != "" %}<a href="#cv">CV</a>{% endif %}
      <a href="#publications">Work</a>
      <a href="#life">Life</a>
      <a href="#notes">Notes</a>
      <a href="#contact">Contact</a>
    </nav>
  </div>
</section>

<nav class="section-navigation" aria-label="Section navigation">
  <div class="section-nav-inner">
    <a class="wordmark" href="#top">{{ name | escape }}</a>
    <div class="section-links">
      <a href="#about">About</a>
      {% if managed == nil or profile.resume != "" %}<a href="#cv">CV</a>{% endif %}
      <a href="#publications">Work</a>
      <a href="#life">Life</a>
      <a href="#notes">Notes</a>
      <a href="#contact">Contact</a>
    </div>
  </div>
</nav>
<div class="page-content">
  <section class="content-section" id="about" aria-labelledby="about-title">
    {% include home/about.html %}
  </section>
  <section class="content-section" id="publications" aria-labelledby="work-title">
    {% include home/work.html %}
  </section>
  <section class="content-section" id="life" aria-labelledby="life-title">
    <h2 class="content-title" id="life-title">Life <span lang="zh">生活日常</span></h2>
    {% include home/journal.html entries=managed.life empty="Life updates and photos will appear here." %}
  </section>
  <section class="content-section" id="notes" aria-labelledby="notes-title">
    <h2 class="content-title" id="notes-title">Notes <span lang="zh">笔记</span></h2>
    {% include home/journal.html entries=managed.notes empty="Public notes will appear here." %}
  </section>
  <section class="content-section contact-section" id="contact" aria-labelledby="contact-title">
    {% include home/contact.html %}
  </section>
  <footer class="content-footer">
    <a href="#top">↑ Back to top</a>
    <span>&copy; {{ 'now' | date: '%Y' }} {{ name | escape }}</span>
  </footer>
</div>
