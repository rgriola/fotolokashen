# Privacy Settings Guide

**Last Updated:** December 2, 2026

**For:** fotolokashen Users

## 📖 Overview

This guide explains profile privacy and who can view each saved location.
Location photos currently use unsigned URLs, and shared location records may
also appear through another person's public save. Avoid sharing sensitive
images until those protections are updated.

## 🔒 Privacy Settings Explained

### 1. Profile Visibility

**What it controls:** Who can view your profile page

**Options:**
- **Public** (Default) - Everyone can see your profile
- **Followers** - Only people who follow you can see your profile
- **Private** - Only you can see your profile

**What people see:**

| Setting | Not Logged In | Logged In (Not Following) | Following You | You (Owner) |
|---------|--------------|--------------------------|--------------|-------------|
| Public | Full profile | Full profile | Full profile | Full profile |
| Followers | Privacy message | Privacy message | Full profile | Full profile |
| Private | Privacy message | Privacy message | Privacy message | Full profile |

**Privacy message includes:**
- Your name and avatar
- Your profile visibility setting
- Option to follow you (for "Followers" setting)
- Sign in/create account prompts (for guests)

**Example:**
If your profile is set to "Followers", someone who doesn't follow you will see:
```
🔒 This Profile is Followers-Only
Follow @yourname to see their profile
[Follow Button]
```

**Best for:**
- **Public:** Content creators, businesses, public figures
- **Followers:** Semi-private accounts, selective sharing
- **Private:** Maximum privacy, personal use only

---

### 2. Show in Search Results

**What it controls:** Whether your profile appears in user search

**Options:**
- ☑️ Enabled (Default) - You appear in search results
- ☐ Disabled - You don't appear in search results

**How it works:**
- When enabled: Users can find you by searching your name or username
- When disabled: You don't appear in any search results or autocomplete suggestions
- Direct URL access: Your profile is still accessible at `/@yourname` (subject to Profile Visibility settings)

**Example:**
```
User searches for "John Smith"

✅ If enabled: Your profile appears in results
❌ If disabled: Your profile doesn't appear (but can still be accessed via /@johnsmith)
```

**Best for:**
- **Enabled:** Want to be discoverable, grow your network
- **Disabled:** Want privacy, only share profile link directly

**Note:** This setting works independently of Profile Visibility. You can be searchable but have a private profile (users will find you but see the privacy message).

---

### 3. Saved Locations Privacy

Choose visibility separately for each saved location:

- **Public** - Anyone can view it, including visitors who are signed out.
- **Private** - Only you can view your save.
- **People I Follow** - You and people you follow can view your save. They must
  be signed in.

For example, if you follow Alex, Alex can see your People I Follow locations.
Alex following you does not grant access unless you also follow Alex.
New saves default to Private. There is no account-wide saved-locations setting.
Profile visibility is separate: making your profile private does not make
your public saves private.

---

### 4. Show Location on Profile

**What it controls:** Whether your city and country appear on your profile

**Options:**
- ☑️ Enabled (Default) - Your location is shown
- ☐ Disabled - Your location is hidden

**How it works:**
- When enabled: "📍 City, Country" appears on your profile
- When disabled: No location information is shown

**Example:**
```
✅ Enabled: Shows "📍 New York, United States"
❌ Disabled: Location line doesn't appear
```

**Best for:**
- **Enabled:** Want to show where you're from, meet local users
- **Disabled:** Privacy concerns, don't want to share location

**Note:** This doesn't affect your ability to save locations or see others' locations. It only controls the display of YOUR city/country on YOUR profile.

---

### 5. Allow Follow Requests

**What it controls:** Whether other users can follow you

**Options:**
- ☑️ Enabled (Default) - Others can follow you
- ☐ Disabled - Follow button is hidden

**How it works:**
- When enabled: Follow button appears on your profile
- When disabled: Instead of a follow button, users see "This user is not accepting follow requests"

**Example:**
```
✅ Enabled: [Follow Button]
❌ Disabled: "This user is not accepting follow requests"
```

**Important notes:**
- Disabling this doesn't remove existing followers (they stay followers)
- You can still follow other people when this is disabled
- Existing followers retain access to followers-only profiles

**Best for:**
- **Enabled:** Want to grow your network, accept new followers
- **Disabled:** Don't want new followers, closed network

---

## 🎯 Common Privacy Scenarios

### Maximum Privacy
For users who want complete privacy:

```
✅ Profile Visibility: Private
☐ Show in Search Results: Disabled
✅ Set each saved location to Private
☐ Show Location on Profile: Disabled
☐ Allow Follow Requests: Disabled
```

**Result:** Your profile and saves have the most restrictive settings. See the
photo and shared-location limitations above.

---

### Public Content Creator
For users who want maximum visibility:

```
✅ Profile Visibility: Public
✅ Show in Search Results: Enabled
✅ Set selected saved locations to Public
✅ Show Location on Profile: Enabled
✅ Allow Follow Requests: Enabled
```

**Result:** Everyone can find you, see your profile, view your public locations, see where you're from, and follow you.

---

### Selective Sharing (Recommended)
For users who want to share a profile with followers and locations with people they follow:

```
✅ Profile Visibility: Followers
✅ Show in Search Results: Enabled
✅ Set selected saved locations to People I Follow
☐ Show Location on Profile: Disabled
✅ Allow Follow Requests: Enabled
```

**Result:** Followers can see your profile. People you follow can see those
saved locations when signed in, even if they do not follow you. Your profile
city and country are hidden.

---

### Semi-Private Discovery
For users who want to be found but control access:

```
✅ Profile Visibility: Followers
☐ Show in Search Results: Disabled
✅ Set selected saved locations to People I Follow
☐ Show Location on Profile: Disabled
✅ Allow Follow Requests: Enabled
```

**Result:** People with your direct link can follow you. Followers can see your
profile; people you follow can see the selected saves when signed in.

---

## 📱 How to Change Your Privacy Settings

1. **Log in** to your account
2. **Click your avatar** in the top right
3. **Go to Profile Settings** or visit `/profile`
4. **Scroll to the Privacy section**
5. **Adjust settings** as desired
6. **Save Changes**
7. To change a saved location, open its sharing controls, select a visibility,
   and update it

## 🔄 When Privacy Changes Take Effect

After you save a privacy setting, the new rules apply to subsequent requests:

**Example 1: Making profile private**
- You change Profile Visibility from "Public" to "Private"
- Someone viewing your profile right now will need to refresh
- After refresh, they see the privacy message (unless they're you)

**Example 2: Removing access to a saved location**
- You change the location from "People I Follow" to "Private"
- Other people can no longer access that save after refreshing
- Previously obtained unsigned image URLs may still work

**Example 3: Someone unfollows you**
- You have Profile Visibility set to "Followers"
- Someone unfollows you while viewing your profile
- They lose access and see the privacy message

---

## ❓ Frequently Asked Questions

### Can I see who viewed my profile?
No, fotolokashen doesn't track profile views. This is for user privacy.

### If I make my profile private, can people still find my locations on the map?
Yes, if a saved location is Public. Profile visibility and each saved location's
visibility are separate.

### What happens to my existing followers if I disable "Allow Follow Requests"?
They remain your followers. This setting only prevents NEW people from following you.

### Can I remove followers?
Currently, no. But you can make your profile private, which hides it from everyone including followers.

### If my profile is "Followers-only", can followers see my private locations?
No. Private saves are owner-only. Followers can see People I Follow saves only
if you also follow them.

### Can I block specific users?
Not yet. This feature is planned for a future update. For now, use privacy settings to control access.

### Does "Show in Search Results" affect Google search?
No. This only affects the in-app user search. Your profile may still appear in Google if it's public.

### Is there an account-wide saved-locations privacy setting?
No. Set the visibility of each saved location individually.

### If I set everything to private, why would I use the app?
You can still:
- Save locations for your own reference
- Use the map to explore
- Plan trips privately
- Keep personal notes on locations

Privacy settings let you use the app as a personal tool without social features.

---

## 🛡️ Security Tips

1. **Review your settings regularly** - Check your privacy settings periodically

2. **Start private, open up later** - If unsure, start with more privacy and relax settings as needed

3. **Be selective with follows** - People you follow can view your People I Follow saves

4. **Check what others see** - View your profile in an incognito window to see what others see

5. **Individual location privacy** - Review the visibility of each saved location

6. **Share your direct link carefully** - Even with search disabled, anyone with `/@yourname` can access your profile (subject to visibility settings)

7. **Understand the direction** - Profile Followers means people who follow you; People I Follow means people you follow

---

## 📞 Need Help?

If you have questions about privacy settings:

1. Check this guide first
2. Visit our FAQ section
3. Contact support at support@fotolokashen.com

**Remember:** Your privacy is in your control. Choose the settings that work best for you!

---

**Last Updated:** January 13, 2026  
**Version:** 2.0 (Phase 2A)
