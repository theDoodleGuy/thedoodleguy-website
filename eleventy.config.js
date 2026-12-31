import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

export default function (eleventyConfig) {
  // Changes on every build so browsers fetch the new stylesheet (cache-busting)
  eleventyConfig.addGlobalData("buildTime", Date.now());

  // The robot check's public key switches the newsletter form over to our own list. Tests can set it another way.
  eleventyConfig.addGlobalData("newsletterCheck", process.env.NEWSLETTER_CHECK || "");

  // Copy static assets straight through to the built site
  eleventyConfig.addPassthroughCopy({ "src/css": "css" });
  eleventyConfig.addPassthroughCopy({ "src/CNAME": "CNAME" });
  eleventyConfig.addPassthroughCopy({ "src/images": "images" });

  // The version of a post's file, named the way Git names it. The blog manager
  // reads these from /saved.json to tell when a change has reached the site.
  eleventyConfig.addFilter("fileVersion", (path) => {
    const file = readFileSync(path);
    return createHash("sha1").update(`blob ${file.length}\0`).update(file).digest("hex");
  });

  // Human-readable date, e.g. "14 April 2026"
  eleventyConfig.addFilter("readableDate", (dateObj) => {
    return new Date(dateObj).toLocaleDateString("en-GB", {
      day: "numeric",
      month: "long",
      year: "numeric",
      timeZone: "Europe/London",
    });
  });

  // ISO date for <time> elements, sitemaps and JSON-LD
  eleventyConfig.addFilter("isoDate", (dateObj) => {
    return new Date(dateObj).toISOString().split("T")[0];
  });

  // Scheduled posts: a post dated in the future is left out of the build
  // until its date arrives (the deploy workflow rebuilds daily to pick it up).
  // Local dev server (npm start) still shows them so you can preview.
  eleventyConfig.addPreprocessor("scheduled-posts", "md", (data) => {
    if (process.env.ELEVENTY_RUN_MODE === "serve") return;
    if (data.page?.inputPath?.includes("/posts/") && data.page.date > new Date()) {
      return false;
    }
  });

  // Newest posts first
  eleventyConfig.addCollection("posts", (collectionApi) => {
    return collectionApi
      .getFilteredByGlob("src/posts/*.md")
      .sort((a, b) => b.date - a.date);
  });

  return {
    dir: {
      input: "src",
      includes: "_includes",
      data: "_data",
      output: "_site",
    },
    markdownTemplateEngine: "njk",
    htmlTemplateEngine: "njk",
  };
}
