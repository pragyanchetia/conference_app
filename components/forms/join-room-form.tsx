"use client";

import * as z from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";
import axios from "axios";
import { useRouter } from "next/navigation";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { toast } from "../ui/use-toast";
import { broadcastDataSync } from "@/lib/share-meeting";

const formSchema = z.object({
  inviteCode: z.string().trim().min(1, {
    message: "Invite code is required!",
  }),
});

const JoinRoomForm = () => {
  const router = useRouter();

  const form = useForm<z.infer<typeof formSchema>>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      inviteCode: "",
    },
  });

  const isLoading = form.formState.isSubmitting;

  const onSubmit = async (values: z.infer<typeof formSchema>) => {
    try {
      await axios.put("/api/room?update=join-room", values);
      toast({ description: "You joined the room." });
      form.reset();
      broadcastDataSync({ type: "rooms-changed" });
      router.refresh();
    } catch (error: any) {
      toast({ description: error?.response?.data?.message || "Could not join this room." });
    }
  };

  return (
    <div className="rounded-xl border border-white/5 bg-dark-1 p-5">
      <h2 className="mb-4 text-lg font-bold text-white">Join via Invite Code</h2>
      <Form {...form}>
        <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
          <FormField
            control={form.control}
            name="inviteCode"
            render={({ field }) => (
              <FormItem>
                <FormLabel className="text-xs font-bold uppercase text-slate-300">
                  Room Invite Code
                </FormLabel>
                <FormControl>
                  <Input
                    disabled={isLoading}
                    className="border-white/10 bg-dark-3 font-mono text-white placeholder:font-sans placeholder:text-slate-400 focus-visible:ring-1 focus-visible:ring-sky-400"
                    {...field}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />

          <Button
            type="submit"
            variant="outline"
            className="w-full border-white/15 bg-dark-3 font-semibold text-white hover:bg-dark-4 hover:text-white"
            disabled={isLoading}
          >
            {isLoading ? "Joining..." : "Join Room"}
          </Button>
        </form>
      </Form>
    </div>
  );
};

export default JoinRoomForm;
