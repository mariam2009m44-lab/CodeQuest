// Fills the lesson header avatar with the character the student picked on avatar.html.
// Falls back to Cody so the circle never renders empty before a character is chosen.
import { renderAvatar, installAvatarStyles } from "./avatars.js";

const holder = document.getElementById("lessonUserAvatar");

if (holder && !holder.firstElementChild) {
  let avatarId = "cody";
  try {
    const saved = localStorage.getItem("cq_avatar");
    if (saved) avatarId = saved;
  } catch (storageError) {
    // Private mode or blocked storage: the default character is enough here.
  }
  installAvatarStyles();
  holder.innerHTML = renderAvatar(avatarId);
}
