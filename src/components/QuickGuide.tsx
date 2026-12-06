import React from 'react';
import { UiLanguage } from '../types';

interface QuickGuideProps {
  lang: UiLanguage;
  onStartScan: () => void;
}

export const QuickGuide: React.FC<QuickGuideProps> = ({ lang, onStartScan }) => {
  const isBn = lang === 'bn';

  const steps = isBn
    ? [
        {
          title: '০১. একসাথে একাধিক কার্ড বা একাধিক ছবি দিন',
          body: 'টেবিলের ওপর ৩-৪টি এনআইডি পাশাপাশি রেখে ১টি পরিষ্কার ছবি তুলুন, অথবা গ্যালারি থেকে পুরো পরিবারের ছবিগুলো একসাথে নির্বাচন করে "পরিবার স্ক্যান করুন" চাপুন। প্রতিটি সদস্যের জন্য আলাদা ট্যাব তৈরি হবে।',
        },
        {
          title: '০২. চাইলে এক এক করেও একই পরিবারে যোগ করুন',
          body: 'প্রথমে ১ম সদস্যের কার্ড স্ক্যান করার পর যদি আরও সদস্য যোগ করতে চান, নতুন ছবি দিয়ে "চলতি পরিবারে যোগ করুন" বাটনে চাপুন—আগের সদস্যদের তথ্য হারাবে না।',
        },
        {
          title: '০৩. "পরেরটি কপি" দিয়ে দ্রুত পোর্টালে পেস্ট করুন',
          body: 'সরকারি ট্যাবলেটে এক পাশে ফ্যামিলি কার্ড ২০২৬ পোর্টাল রাখুন। ডেক-এর উপরে থাকা "পরেরটি কপি" বাটন চাপলে নাম, এনআইডি, জন্ম তারিখ ও পিতা-মাতার নাম ধারাবাহিকভাবে কপি হবে, আর ১ম সদস্য শেষ হলে ২য় সদস্যে যাওয়া যাবে।',
        },
        {
          title: '০৪. এক সাথে পুরো পরিবার সেভ ও ঠিকানা শেয়ার',
          body: 'একবার খানা/হোল্ডিং নম্বর লিখে "পুরো পরিবার সেভ" চাপলে সব সদস্য সংরক্ষিত তালিকায় যুক্ত হবে। পেছনের অংশের ঠিকানা সবার ক্ষেত্রে প্রযোজ্য হলে "সবার ঠিকানায় বসান" বাটন ব্যবহার করুন।',
        },
      ]
    : [
        {
          title: '01. Scan Multiple Cards in 1 Photo or a Multi-File Batch',
          body: 'Lay 3–4 NIDs side by side for a single clear photo, or pick all family photos together via Select Photos and tap Scan Family Batch. Each person is split into their own numbered member tab automatically.',
        },
        {
          title: '02. Or Add Members One-by-One to the Same Family',
          body: 'If a household has mixed NIDs and Birth Certificates, scan Member 1 first, then take the next photo and tap "Add to Current Family" to append Member 2, 3, and 4 without losing previous tabs.',
        },
        {
          title: '03. Use "Copy Next" Between Tabs on Restricted Tablets',
          body: 'Keep your Family Card 2026 portal open in another browser tab (or Android Split Screen). Tap "Copy Next" to copy Name, ID, DOB, and Parents in sequence, then advance to the next member tab.',
        },
        {
          title: '04. Shared Holding Number, Address & Whole-Family Save',
          body: 'Enter the Household / Holding No. once at the top of the deck, optionally tap "Apply Address to All", and use "Save Whole Family" to store every member together for CSV export.',
        },
      ];

  return (
    <section className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200">
        <div>
          <h2 className="text-xl font-semibold text-slate-900">
            {isBn
              ? 'সরকারি ট্যাবলেটে দ্রুত কাজ করার নিয়ম'
              : 'Field Guide for Multi-Member Family Scans'}
          </h2>
          <p className="text-sm text-slate-600 mt-1">
            {isBn
              ? 'কোনো এক্সটার্নাল অ্যাপ ছাড়াই পুরো পরিবারের এনআইডি ও জন্ম নিবন্ধন এন্ট্রি করার পদ্ধতি।'
              : 'Practical workflow for Family Card 2026 households on restricted tablets.'}
          </p>
        </div>
        <button
          type="button"
          onClick={onStartScan}
          className="min-h-[44px] px-5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold whitespace-nowrap cursor-pointer"
        >
          {isBn ? 'স্ক্যান শুরু করুন' : 'Back to Scanner'}
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {steps.map((step) => (
          <div
            key={step.title}
            className="p-5 rounded-xl border border-slate-200 bg-slate-50/70 flex flex-col gap-2"
          >
            <h3 className="text-base font-semibold text-slate-900">
              {step.title}
            </h3>
            <p className="text-sm text-slate-600 leading-relaxed">{step.body}</p>
          </div>
        ))}
      </div>
    </section>
  );
};
