import { useAction } from "convex/react";
import { api } from "../../convex/_generated/api";
import { useMakeContactMutation } from "../store/apis/contactApi";
import type { ContactState } from "../store/interfaces/contactInterface";
import { convex } from "./client";
import { useConvexRequest, type Request } from "./request";

interface ContactRequest {
  form: ContactState;
  recaptchaToken: string;
}

const useDjangoContact = (): Request<ContactRequest> => {
  const [makeContact, state] = useMakeContactMutation();
  const send = ({ form, recaptchaToken }: ContactRequest) => {
    const data = new FormData();
    Object.entries(form).forEach(([key, value]) => data.append(key, value));
    data.append("recaptcha_token", recaptchaToken);
    return makeContact(data);
  };
  return [send, state];
};

const useConvexContact = (): Request<ContactRequest> => {
  const send = useAction(api.contact.send);
  return useConvexRequest((request) => send(request));
};

export const useContact: () => Request<ContactRequest> = convex ? useConvexContact : useDjangoContact;
