// Everything about the newsletter's emails that belongs to theDoodleGuy. The ready-made templates and the editor take their
// colours and letters from here, so changing this file changes them all.
export const BRAND = {
  name: 'theDoodleGuy',
  colours: { back: '#FFFEF8', card: '#FFFFFF', ink: '#17161A', quiet: '#5C5A66', button: '#FFE94A', link: '#2B4EFF' },
  // Email apps only show letters the reader already has, so each ends with common ones.
  font: "Karla,'Trebuchet MS',Verdana,sans-serif",
  display: "'Archivo Black','Arial Black',Impact,sans-serif",
  // The picture that goes with a blog post, used when a post is put in a newsletter. Null if the site doesn't make them.
  postPicture: (site, slug) => `${site}/og/${slug}.png`,
  signoff: '~ theDoodleGuy ✏️',
  why: 'You’re getting this because you joined the list at thedoodleguy.com.',
  confirm: {
    subject: 'One click and you’re on the list',
    words: ['Hello. Someone, hopefully you, asked for theDoodleGuy newsletter to come to this address.', 'Press the button to confirm it. If it wasn’t you, ignore this and you won’t hear from me again.'],
    button: 'Yes, sign me up'
  }
};
