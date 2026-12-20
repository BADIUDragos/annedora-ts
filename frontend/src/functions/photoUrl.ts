const upload = "res.cloudinary.com/drr5veysu/image/upload/";

// Asks Cloudinary for a photo at the size it is shown, in the lightest format the browser takes.
// The originals are several times larger. Any other address is returned as it is.
export const photoUrl = (url: string, size = "w_800"): string =>
  url.replace(upload, `${upload}f_auto,q_auto,c_limit,${size}/`);
